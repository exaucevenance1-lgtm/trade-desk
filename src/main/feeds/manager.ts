/**
 * Gestionnaire des flux : choisit pour chaque symbole la première source disponible du catalogue,
 * re-route automatiquement quand un connecteur tombe ou revient, et garde la dernière cotation connue.
 * Mode « démo » : uniquement le flux de démonstration, signalé partout.
 */
import type { ProviderStatus } from '../../core/backoff';
import { CATALOG, type CatalogEntry } from '../../core/catalog';
import type { Candle, PriceFeed, Quote, SymbolInfo, Timeframe } from '../../core/feed';
import { DemoFeed } from '../../core/feeds/demo';
import type { Provider, ProviderQuote } from './provider';

export type FeedMode = 'réel' | 'démo';
export interface FeedSymbol extends SymbolInfo { source: string | null; nature: string | null; available: boolean; note?: string }
export interface FeedStatus { mode: FeedMode; providers: ProviderStatus[] }

interface RouteChoice { provider: Provider; native: string }

export class FeedManager implements PriceFeed {
  id = 'manager';
  name = 'Sources réelles';
  nature = 'TEMPS RÉEL' as const;

  private routes = new Map<string, RouteChoice>(); // symbole → source choisie
  /** Symboles suivis par consommateur (fenêtre, alertes…) ; l'ensemble suivi est leur union. */
  private wantedBy = new Map<string, Set<string>>();
  private get wanted() { return new Set([...this.wantedBy.values()].flatMap((x) => [...x])); }
  private last = new Map<string, Quote>();
  private quoteListeners = new Set<(q: Quote) => void>();
  private statusListeners = new Set<(s: FeedStatus) => void>();
  private symbolsListeners = new Set<() => void>();
  private demo: DemoFeed | null = null;
  private demoUnsub: (() => void) | null = null;
  private routeKey = '';
  private statusTimer: NodeJS.Timeout | null = null;

  constructor(private providers: Provider[], public mode: FeedMode = 'réel', private catalog: CatalogEntry[] = CATALOG) {
    for (const p of providers) p.setHandlers((q) => this.onProviderQuote(p, q), () => this.onProviderStatus());
  }

  start() {
    if (this.mode === 'démo') this.startDemo();
    else this.providers.forEach((p) => p.start());
    this.reroute();
    // l'heure du dernier message change sans changement d'état : état renvoyé toutes les 2 s (qualité du flux)
    if (!this.statusTimer) this.statusTimer = setInterval(() => this.emitStatus(), 2000);
  }

  stop() {
    if (this.statusTimer) { clearInterval(this.statusTimer); this.statusTimer = null; }
    this.providers.forEach((p) => p.stop());
    this.demoUnsub?.();
    this.demoUnsub = null;
  }

  setMode(mode: FeedMode) {
    if (mode === this.mode) return;
    this.stop();
    this.mode = mode;
    this.last.clear();
    this.routes.clear();
    this.routeKey = '';
    this.start();
    this.symbolsListeners.forEach((l) => l());
    this.emitStatus();
  }

  private startDemo() {
    this.demo ??= new DemoFeed();
    this.demoUnsub?.();
    this.demoUnsub = this.demo.subscribe(this.demo.listSymbols().map((s) => s.symbol), (q) => this.publish(q));
  }

  // ---------- routage ----------
  private choose(e: CatalogEntry): RouteChoice | null {
    for (const r of e.routes) {
      const p = this.providers.find((x) => x.id === r.provider);
      if (!p || !p.ready) continue;
      const native = p.resolve(r.ticker);
      if (native) return { provider: p, native };
    }
    return null;
  }

  private reroute() {
    if (this.mode === 'démo') return;
    const next = new Map<string, RouteChoice>();
    for (const e of this.catalog) {
      const c = this.choose(e);
      if (c) next.set(e.symbol, c);
    }
    this.routes = next;
    // abonnements par fournisseur
    for (const p of this.providers) {
      const natives = [...this.wanted].flatMap((s) => { const r = next.get(s); return r && r.provider === p ? [r.native] : []; });
      p.setSubscriptions([...new Set(natives)]);
    }
    const key = [...next].map(([s, r]) => `${s}:${r.provider.id}:${r.native}`).join('|');
    if (key !== this.routeKey) {
      // une cotation d'une ancienne source n'est plus valable pour ce symbole
      for (const s of [...this.last.keys()]) {
        const q = this.last.get(s)!;
        const r = next.get(s);
        if (!r || r.provider.sourceLabel(r.native) !== q.source) this.last.delete(s);
      }
      this.routeKey = key;
      this.symbolsListeners.forEach((l) => l());
    }
  }

  private onProviderStatus() {
    this.reroute();
    this.emitStatus();
  }

  private onProviderQuote(p: Provider, q: ProviderQuote) {
    for (const [symbol, r] of this.routes) {
      if (r.provider !== p || r.native !== q.ticker) continue;
      const { ticker: _t, ...rest } = q;
      this.publish({ ...rest, symbol, source: p.sourceLabel(r.native) });
    }
  }

  private publish(q: Quote) {
    this.last.set(q.symbol, q);
    if (this.mode === 'démo' || this.wanted.has(q.symbol)) this.quoteListeners.forEach((l) => l(q));
  }

  private emitStatus() { const s = this.status(); this.statusListeners.forEach((l) => l(s)); }

  // ---------- API ----------
  status(): FeedStatus {
    return { mode: this.mode, providers: this.mode === 'démo' ? [] : this.providers.map((p) => p.status()) };
  }

  listSymbols(): FeedSymbol[] {
    if (this.mode === 'démo') {
      return (this.demo ??= new DemoFeed()).listSymbols().map((s) => ({ ...s, source: 'Démonstration (prix générés)', nature: 'DÉMO', available: true }));
    }
    return this.catalog.map((e) => {
      const r = this.routes.get(e.symbol);
      return { symbol: e.symbol, name: e.name, category: e.category, digits: e.digits, note: e.note,
        source: r ? r.provider.sourceLabel(r.native) : null, nature: r ? r.provider.nature : null, available: !!r };
    });
  }

  async getHistory(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    if (this.mode === 'démo') return this.demo!.getHistory(symbol, tf, limit);
    const r = this.routes.get(symbol);
    if (!r) throw new Error(`Aucune source disponible pour ${symbol}`);
    return r.provider.history(r.native, tf, limit);
  }

  subscribe(symbols: string[], onQuote: (q: Quote) => void): () => void {
    const d = this.wantedBy.get('défaut') ?? new Set<string>();
    symbols.forEach((s) => d.add(s));
    this.wantedBy.set('défaut', d);
    this.quoteListeners.add(onQuote);
    this.reroute();
    symbols.forEach((s) => { const q = this.last.get(s); if (q) onQuote(q); });
    return () => { this.quoteListeners.delete(onQuote); };
  }

  /** Remplace les symboles suivis par un consommateur (« fenêtre », « alertes »…). */
  setWanted(key: string, symbols: string[]) {
    this.wantedBy.set(key, new Set(symbols));
    this.reroute();
  }

  /** Dernière cotation connue d'un symbole. */
  lastQuote(symbol: string) { return this.last.get(symbol); }

  onStatus(l: (s: FeedStatus) => void) { this.statusListeners.add(l); return () => this.statusListeners.delete(l); }
  onSymbolsChanged(l: () => void) { this.symbolsListeners.add(l); return () => this.symbolsListeners.delete(l); }
}
