/**
 * Connecteur Yahoo Finance (point d'accès public non officiel, usage personnel, sans clé).
 * Données DIFFÉRÉES (délai variable selon la bourse, jusqu'à ~15–20 min) : jamais présentées comme du temps réel.
 * Interrogation périodique (20 s) ; en cas d'échec, attente exponentielle.
 */
import { backoffDelay } from '../../core/backoff';
import type { Candle, Timeframe } from '../../core/feed';
import { aggregate, parseYahooChart } from '../../core/parsers';
import { Provider } from './provider';

const HIST: Record<Timeframe, { interval: string; range: string; agg?: Timeframe }> = {
  '1m': { interval: '1m', range: '5d' }, '5m': { interval: '5m', range: '1mo' }, '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' }, '1h': { interval: '60m', range: '6mo' }, '4h': { interval: '60m', range: '2y', agg: '4h' },
  '1d': { interval: '1d', range: '5y' }, '1w': { interval: '1wk', range: '10y' }, '1M': { interval: '1mo', range: 'max' },
};

export class YahooProvider extends Provider {
  readonly id = 'yahoo' as const;
  readonly label = 'Yahoo Finance (différé)';
  readonly nature = 'DIFFÉRÉ' as const;
  readonly expectedEveryMs = 20000;

  private subs: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private attempt = 0;

  constructor(private fetchFn: typeof fetch = (...a) => fetch(...a), private pollMs = 20000,
    private base = 'https://query1.finance.yahoo.com') {
    super();
    this.state = 'connecté';
    this.detail = 'en attente d’abonnement';
  }

  start() { this.stopped = false; this.schedule(0); }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.setState('déconnecté', 'arrêté'); }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), ms);
  }

  private async get(ticker: string, interval: string, range: string) {
    const r = await this.fetchFn(`${this.base}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`,
      { headers: { 'User-Agent': 'Mozilla/5.0 TradeDesk' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseYahooChart(await r.json());
  }

  private async poll() {
    if (!this.subs.length) { this.schedule(this.pollMs); return; }
    let ok = 0, lastErr = '';
    const batch = [...this.subs];
    for (const t of batch) {
      if (this.stopped) return;
      try {
        const { quote } = await this.get(t, '1m', '1d');
        if (quote) { this.emit(quote); ok++; }
      } catch (e) { lastErr = (e as Error).message; }
    }
    if (ok > 0) {
      this.attempt = 0;
      this.setState('connecté', `${ok}/${batch.length} actifs mis à jour`, ok < batch.length ? lastErr : null);
      this.schedule(this.pollMs);
    } else {
      const delay = backoffDelay(this.attempt++, 5000, 120000);
      this.reconnects++;
      this.setState('reconnexion', `nouvelle tentative dans ${Math.round(delay / 1000)} s`, lastErr || 'aucune réponse');
      this.schedule(delay);
    }
  }

  resolve(ticker: string) { return ticker; }

  setSubscriptions(native: string[]) {
    const changed = native.some((s) => !this.subs.includes(s));
    this.subs = native;
    if (changed && !this.stopped) this.schedule(0);
  }

  async history(native: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    const h = HIST[tf];
    const { candles } = await this.get(native, h.interval, h.range);
    return (h.agg ? aggregate(candles, h.agg) : candles).slice(-limit);
  }

  sourceLabel(native: string) { return `Yahoo Finance · ${native} (différé)`; }
}
