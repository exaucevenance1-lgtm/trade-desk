/**
 * Flux de DÉMONSTRATION — prix générés (marche aléatoire déterministe), JAMAIS des cours réels.
 * Toutes les cotations sont marquées `nature: 'DÉMO'` et `source: 'Démonstration (prix générés)'`.
 * Les niveaux de départ sont des ordres de grandeur arbitraires, pas des cotations.
 */
import { tfSeconds, type Candle, type PriceFeed, type Quote, type SymbolInfo, type Timeframe } from '../feed';

interface DemoDef extends SymbolInfo { start: number; dailyVol: number; spread: number }

export const DEMO_SYMBOLS: DemoDef[] = [
  { symbol: 'XAUUSD', name: 'Or / Dollar US', category: 'Métaux', digits: 2, start: 3650, dailyVol: 0.012, spread: 0.2 },
  { symbol: 'BTCUSD', name: 'Bitcoin / Dollar US', category: 'Crypto', digits: 2, start: 59000, dailyVol: 0.03, spread: 6 },
  { symbol: 'ETHUSD', name: 'Ethereum / Dollar US', category: 'Crypto', digits: 2, start: 2900, dailyVol: 0.04, spread: 0.8 },
  { symbol: 'XAGUSD', name: 'Argent / Dollar US', category: 'Métaux', digits: 3, start: 42, dailyVol: 0.018, spread: 0.02 },
  { symbol: 'EURUSD', name: 'Euro / Dollar US', category: 'Forex', digits: 5, start: 1.08, dailyVol: 0.005, spread: 0.00008 },
  { symbol: 'GBPUSD', name: 'Livre / Dollar US', category: 'Forex', digits: 5, start: 1.27, dailyVol: 0.006, spread: 0.0001 },
  { symbol: 'USDJPY', name: 'Dollar US / Yen', category: 'Forex', digits: 3, start: 150, dailyVol: 0.006, spread: 0.012 },
  { symbol: 'NAS100', name: 'NASDAQ 100', category: 'Indices', digits: 1, start: 21000, dailyVol: 0.012, spread: 1.5 },
  { symbol: 'SPX500', name: 'S&P 500', category: 'Indices', digits: 1, start: 6000, dailyVol: 0.009, spread: 0.5 },
  { symbol: 'US30', name: 'Dow Jones', category: 'Indices', digits: 1, start: 44000, dailyVol: 0.008, spread: 2 },
  { symbol: 'DE40', name: 'DAX', category: 'Indices', digits: 1, start: 20000, dailyVol: 0.01, spread: 1.2 },
  { symbol: 'UKOIL', name: 'Pétrole Brent', category: 'Matières premières', digits: 2, start: 72, dailyVol: 0.02, spread: 0.03 },
];

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
/** Loi normale (Box-Muller). */
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

interface Live { price: number; open: number; high: number; low: number; prevClose: number; volume: number }

export class DemoFeed implements PriceFeed {
  id = 'demo';
  name = 'Démonstration (prix générés)';
  nature = 'DÉMO' as const;
  private live = new Map<string, Live>();
  private rnd = prng(20261128);

  constructor(private now: () => number = Date.now) {
    for (const d of DEMO_SYMBOLS) {
      const r = prng(hash(d.symbol));
      const prevClose = d.start * (1 + gauss(r) * d.dailyVol * 0.5);
      const open = prevClose * (1 + gauss(r) * d.dailyVol * 0.1);
      this.live.set(d.symbol, { price: d.start, open, high: Math.max(open, d.start), low: Math.min(open, d.start), prevClose, volume: 0 });
    }
  }

  listSymbols(): SymbolInfo[] {
    return DEMO_SYMBOLS.map(({ symbol, name, category, digits }) => ({ symbol, name, category, digits }));
  }

  private def(symbol: string) {
    const d = DEMO_SYMBOLS.find((x) => x.symbol === symbol);
    if (!d) throw new Error(`symbole inconnu du flux démo : ${symbol}`);
    return d;
  }

  quote(symbol: string): Quote {
    const d = this.def(symbol);
    const l = this.live.get(symbol)!;
    const half = d.spread / 2;
    return {
      symbol, bid: round(l.price - half, d.digits), ask: round(l.price + half, d.digits), last: round(l.price, d.digits),
      open: round(l.open, d.digits), high: round(l.high, d.digits), low: round(l.low, d.digits),
      prevClose: round(l.prevClose, d.digits), change: round(l.price - l.prevClose, d.digits),
      changePct: ((l.price - l.prevClose) / l.prevClose) * 100, volume: Math.round(l.volume),
      time: this.now(), source: this.name, nature: 'DÉMO',
    };
  }

  /** Historique généré à rebours à partir du prix courant (déterministe par symbole et unité de temps). */
  async getHistory(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    const d = this.def(symbol);
    const sec = tfSeconds(tf);
    const r = prng(hash(symbol + tf));
    const sigma = d.dailyVol * Math.sqrt(sec / 86400);
    const lastOpen = Math.floor(this.now() / 1000 / sec) * sec;
    const out: Candle[] = [];
    let close = this.live.get(symbol)!.price;
    for (let i = 0; i < limit; i++) {
      const open = close / Math.exp(gauss(r) * sigma);
      const wick = () => Math.abs(gauss(r)) * sigma * 0.5;
      const high = Math.max(open, close) * (1 + wick());
      const low = Math.min(open, close) * (1 - wick());
      const volume = Math.round(1000 * (0.5 + r()) * Math.sqrt(sec / 60));
      out.push({ time: lastOpen - i * sec, open: round(open, d.digits), high: round(high, d.digits),
        low: round(low, d.digits), close: round(close, d.digits), volume });
      close = open;
    }
    return out.reverse();
  }

  /** Fait avancer les prix de `dtMs` (utilisé par le minuteur et par les tests). */
  step(dtMs: number) {
    for (const d of DEMO_SYMBOLS) {
      const l = this.live.get(d.symbol)!;
      l.price *= Math.exp(gauss(this.rnd) * d.dailyVol * Math.sqrt(dtMs / 86400e3));
      l.high = Math.max(l.high, l.price);
      l.low = Math.min(l.low, l.price);
      l.volume += this.rnd() * 20;
    }
  }

  subscribe(symbols: string[], onQuote: (q: Quote) => void): () => void {
    const wanted = symbols.filter((s) => this.live.has(s));
    wanted.forEach((s) => onQuote(this.quote(s)));
    const id = setInterval(() => {
      this.step(1000);
      wanted.forEach((s) => onQuote(this.quote(s)));
    }, 1000);
    return () => clearInterval(id);
  }
}
