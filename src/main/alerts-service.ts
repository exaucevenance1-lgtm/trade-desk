/**
 * Service d'alertes (processus principal) : surveille les cotations même quand la fenêtre est cachée
 * dans la barre système, déclenche, enregistre l'historique et notifie. Rappels de sessions de marché.
 * Indépendant d'Electron grâce à l'interface `Notifier` (testable).
 */
import { afterFire, canFire, describeAlert, evaluate, newState, validateAlert, type EvalState, type PriceAlert } from '../core/alerts';
import type { Quote } from '../core/feed';
import { DEFAULT_CLOSE_MINUTES, DEFAULT_OPEN_MINUTES, dueReminders, type SessionRule } from '../core/sessionAlerts';
import { DEFAULT_MARKETS } from '../core/sessions';
import type { AlertEvent, Store } from './db/database';

export interface Notification {
  title: string;
  body: string;
  sound: string | null; // null = silencieux
  windows: boolean;
  app: boolean;
  symbol?: string;
}
export interface Notifier { notify(n: Notification): void }

/** Source de cotations minimale (FeedManager ou flux de test). */
export interface QuoteSource {
  subscribe(symbols: string[], cb: (q: Quote) => void): () => void;
  setWanted(key: string, symbols: string[]): void;
}

const SESSION_TICK_MS = 15000;

/** Règles de session proposées au départ (désactivées : l'utilisateur choisit). */
export function defaultSessionRules(): SessionRule[] {
  return ['FX-LON', 'FX-NY', 'FX-TYO', 'FX-SYD'].flatMap((m) => [
    { id: `${m}-open`, marketId: m, event: 'open' as const, minutesBefore: [...DEFAULT_OPEN_MINUTES], sound: 'carillon', enabled: false },
    { id: `${m}-close`, marketId: m, event: 'close' as const, minutesBefore: [...DEFAULT_CLOSE_MINUTES], sound: 'cloche', enabled: false },
  ]);
}

export class AlertService {
  private alerts: PriceAlert[] = [];
  private states = new Map<string, EvalState>();
  private rules: SessionRule[] = [];
  private unsub: (() => void) | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastSessionCheck = 0;
  private listeners = new Set<(e: { type: 'alerts' | 'fired' | 'rules'; event?: AlertEvent }) => void>();

  constructor(private store: Store, private feed: QuoteSource, private notifier: Notifier, private now: () => number = Date.now) {}

  start() {
    this.alerts = this.store.listAlerts();
    this.rules = this.store.listSessionRules();
    if (!this.rules.length) { this.rules = defaultSessionRules(); this.rules.forEach((r) => this.store.saveSessionRule(r)); }
    this.unsub = this.feed.subscribe([], (q) => this.onQuote(q));
    this.refreshWanted();
    this.lastSessionCheck = this.now() - SESSION_TICK_MS;
    this.timer = setInterval(() => this.tick(), SESSION_TICK_MS);
    this.tick();
  }

  stop() {
    this.unsub?.();
    if (this.timer) clearInterval(this.timer);
  }

  onChange(l: (e: { type: 'alerts' | 'fired' | 'rules'; event?: AlertEvent }) => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit(type: 'alerts' | 'fired' | 'rules', event?: AlertEvent) { this.listeners.forEach((l) => l({ type, event })); }

  private refreshWanted() {
    this.feed.setWanted('alertes', [...new Set(this.alerts.filter((a) => a.active).map((a) => a.symbol))]);
  }

  // ---------- gestion des alertes ----------
  list() { return this.alerts; }
  activeCount() { return this.alerts.filter((a) => a.active).length; }

  upsert(input: PriceAlert): PriceAlert {
    const errors = validateAlert(input);
    if (errors.length) throw new Error(errors.join(' '));
    const existing = this.alerts.find((a) => a.id === input.id);
    const a: PriceAlert = existing
      ? { ...input, createdAt: existing.createdAt, lastTriggeredAt: existing.lastTriggeredAt, triggerCount: existing.triggerCount }
      : { ...input, createdAt: this.now(), lastTriggeredAt: null, triggerCount: 0 };
    this.store.saveAlert(a);
    this.alerts = existing ? this.alerts.map((x) => (x.id === a.id ? a : x)) : [...this.alerts, a];
    this.states.delete(a.id); // nouvelle référence de prix après modification
    this.refreshWanted();
    this.emit('alerts');
    return a;
  }

  setActive(id: string, active: boolean) {
    const a = this.alerts.find((x) => x.id === id);
    if (!a) throw new Error('alerte introuvable');
    // réactiver une alerte « une fois » déjà déclenchée la réarme
    const next = { ...a, active, triggerCount: active && a.repeat === 'once' ? 0 : a.triggerCount };
    this.store.saveAlert(next);
    this.alerts = this.alerts.map((x) => (x.id === id ? next : x));
    this.states.delete(id);
    this.refreshWanted();
    this.emit('alerts');
  }

  remove(id: string) {
    this.store.deleteAlert(id);
    this.alerts = this.alerts.filter((a) => a.id !== id);
    this.states.delete(id);
    this.refreshWanted();
    this.emit('alerts');
  }

  // ---------- évaluation ----------
  onQuote(q: Quote) {
    const now = this.now();
    for (const a of this.alerts) {
      if (a.symbol !== q.symbol || !a.active) continue;
      let st = this.states.get(a.id);
      if (!st) { st = newState(); this.states.set(a.id, st); }
      const t = evaluate(a, st, q);
      if (!t || !canFire(a, now)) continue;
      const updated = afterFire(a, now);
      this.store.saveAlert(updated);
      this.alerts = this.alerts.map((x) => (x.id === a.id ? updated : x));
      const ev = this.store.addEvent(t);
      const sound = a.notify.includes('sound') ? a.sound : null;
      this.notifier.notify({
        title: `Alerte ${a.symbol}`,
        body: `${t.message}\nDéclencheur : ${t.target} · prix observé : ${t.observed}\n${q.source} (${q.nature})`,
        sound, windows: a.notify.includes('windows'), app: true, symbol: a.symbol,
      });
      this.emit('fired', ev);
      this.emit('alerts');
    }
  }

  /** Expirations et rappels de session. */
  tick() {
    const now = this.now();
    let changed = false;
    for (const a of this.alerts) {
      if (a.active && a.expiresAt !== null && now >= a.expiresAt) {
        const next = { ...a, active: false };
        this.store.saveAlert(next);
        this.alerts = this.alerts.map((x) => (x.id === a.id ? next : x));
        this.store.addEvent({ alertId: a.id, symbol: a.symbol, kind: a.kind, target: 0, observed: 0, time: now, source: '', nature: '',
          message: `Alerte expirée sans déclenchement : ${describeAlert(a)}` });
        changed = true;
      }
    }
    if (changed) { this.refreshWanted(); this.emit('alerts'); }

    for (const r of dueReminders(this.rules, DEFAULT_MARKETS, this.lastSessionCheck, now)) {
      if (!this.store.markSent(r.key)) continue;
      const what = r.event === 'open' ? 'ouvre' : 'ferme';
      const msg = `${r.marketName} ${what} dans ${r.minutesBefore} min (${new Date(r.eventTime).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})`;
      const ev = this.store.addEvent({ alertId: null, symbol: r.marketId, kind: `session-${r.event}` as never, target: r.minutesBefore,
        observed: 0, time: now, source: 'Horaires des marchés', nature: '', message: msg });
      this.notifier.notify({ title: 'Session de marché', body: msg, sound: r.sound === 'aucun' ? null : r.sound, windows: true, app: true });
      this.emit('fired', ev);
    }
    this.lastSessionCheck = now;
  }

  // ---------- règles de session ----------
  sessionRules() { return this.rules; }
  saveSessionRule(r: SessionRule) {
    if (!DEFAULT_MARKETS.some((m) => m.id === r.marketId)) throw new Error('marché inconnu');
    if (!r.minutesBefore.every((m) => Number.isInteger(m) && m > 0 && m <= 24 * 60)) throw new Error('délais : minutes entières entre 1 et 1440');
    const clean = { ...r, minutesBefore: [...new Set(r.minutesBefore)].sort((a, b) => b - a) };
    this.store.saveSessionRule(clean);
    this.rules = this.rules.some((x) => x.id === r.id) ? this.rules.map((x) => (x.id === r.id ? clean : x)) : [...this.rules, clean];
    this.emit('rules');
    return clean;
  }
  deleteSessionRule(id: string) {
    this.store.deleteSessionRule(id);
    this.rules = this.rules.filter((r) => r.id !== id);
    this.emit('rules');
  }

  events(limit?: number) { return this.store.listEvents(limit); }
  clearEvents() { this.store.clearEvents(); this.emit('alerts'); }
}
