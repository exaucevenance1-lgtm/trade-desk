/**
 * Connecteur Binance (données publiques, sans clé) : WebSocket « @ticker » en temps réel + REST pour l'historique.
 * Reconnexion exponentielle ; chien de garde : sans message pendant 20 s, la connexion est relancée.
 * Les prix Binance (BTCUSDT) ne sont PAS ceux du courtier (BTCUSD Exness) : symbole et source distincts.
 */
import { backoffDelay } from '../../core/backoff';
import type { Candle, Timeframe } from '../../core/feed';
import { parseBinanceKlines, parseBinanceTicker } from '../../core/parsers';
import { Provider } from './provider';

const INTERVAL: Record<Timeframe, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w', '1M': '1M' };

export interface BinanceOptions {
  wsUrls?: string[];
  restUrls?: string[];
  watchdogMs?: number;
  fetchFn?: typeof fetch;
  baseDelayMs?: number;
}

export class BinanceProvider extends Provider {
  readonly id = 'binance' as const;
  readonly label = 'Binance (crypto)';
  readonly nature = 'TEMPS RÉEL' as const;
  readonly expectedEveryMs = 1000;

  private ws: WebSocket | null = null;
  private subs: string[] = [];
  private stopped = true;
  private attempt = 0;
  private urlIdx = 0;
  private retry: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private opts: Required<BinanceOptions>;
  /** Cause de la prochaine fermeture (chien de garde), conservée jusqu'à la reconnexion. */
  private closeReason: string | null = null;

  constructor(opts: BinanceOptions = {}) {
    super();
    this.opts = {
      wsUrls: opts.wsUrls ?? ['wss://stream.binance.com:9443/stream', 'wss://data-stream.binance.vision/stream'],
      restUrls: opts.restUrls ?? ['https://api.binance.com', 'https://data-api.binance.vision'],
      watchdogMs: opts.watchdogMs ?? 20000,
      fetchFn: opts.fetchFn ?? ((...a) => fetch(...a)),
      baseDelayMs: opts.baseDelayMs ?? 1000,
    };
    // tant qu'aucun abonnement n'est demandé, le connecteur est disponible (données publiques)
    this.state = 'connecté';
    this.detail = 'en attente d’abonnement';
  }

  start() { this.stopped = false; if (this.subs.length) this.connect(); }

  stop() {
    this.stopped = true;
    this.clearTimers();
    this.ws?.close();
    this.ws = null;
    this.setState('déconnecté', 'arrêté');
  }

  private clearTimers() {
    if (this.retry) clearTimeout(this.retry);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.retry = this.watchdog = null;
  }

  private armWatchdog() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      this.closeReason = `aucun message depuis ${this.opts.watchdogMs / 1000} s`;
      this.ws?.close();
    }, this.opts.watchdogMs);
  }

  private connect() {
    if (this.stopped || !this.subs.length) return;
    this.clearTimers();
    const old = this.ws;
    this.ws = null;
    old?.close();
    const base = this.opts.wsUrls[this.urlIdx % this.opts.wsUrls.length];
    const url = `${base}?streams=${this.subs.map((s) => `${s.toLowerCase()}@ticker`).join('/')}`;
    this.setState(this.reconnects ? 'reconnexion' : 'connexion', `connexion à ${new URL(base).host}`, this.status().error);
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch (e) { this.scheduleReconnect((e as Error).message); return; }
    this.ws = ws;
    this.armWatchdog();
    ws.onopen = () => { if (this.ws === ws) { this.attempt = 0; this.setState('connecté', `flux ${new URL(base).host}`, null); } };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.armWatchdog();
      let raw: unknown;
      try { raw = JSON.parse(String(ev.data)); } catch { return; }
      const q = parseBinanceTicker(raw);
      if (q) this.emit(q);
    };
    ws.onerror = () => { /* suivi par onclose */ };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.scheduleReconnect(this.closeReason ?? `connexion fermée ou impossible (code ${ev.code})`);
      this.closeReason = null;
    };
  }

  private scheduleReconnect(reason: string) {
    if (this.stopped) return;
    this.clearTimers();
    const delay = backoffDelay(this.attempt++, this.opts.baseDelayMs);
    this.reconnects++;
    this.urlIdx++; // alterne entre l'adresse principale et l'adresse de secours
    this.setState('reconnexion', `nouvelle tentative dans ${Math.round(delay / 100) / 10} s`, reason);
    this.retry = setTimeout(() => this.connect(), delay);
  }

  resolve(ticker: string) { return /^[A-Z0-9]{5,20}$/.test(ticker) ? ticker : null; }

  setSubscriptions(native: string[]) {
    const same = native.length === this.subs.length && native.every((s) => this.subs.includes(s));
    this.subs = native;
    if (!same && !this.stopped) {
      if (native.length) this.connect();
      else { this.ws?.close(); this.ws = null; }
    }
  }

  async history(native: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    let lastErr: Error | null = null;
    for (const base of this.opts.restUrls) {
      try {
        const r = await this.opts.fetchFn(`${base}/api/v3/klines?symbol=${native}&interval=${INTERVAL[tf]}&limit=${Math.min(limit, 1000)}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return parseBinanceKlines(await r.json());
      } catch (e) { lastErr = e as Error; }
    }
    throw new Error(`Historique Binance indisponible : ${lastErr?.message}`);
  }

  sourceLabel(native: string) { return `Binance · ${native}`; }
}
