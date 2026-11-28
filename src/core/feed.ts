/**
 * Contrat commun des connecteurs de prix (démo, MT5, Binance, Yahoo…).
 * Chaque cotation porte sa NATURE et sa SOURCE : l'interface ne peut pas présenter un prix sans elles.
 */

export type DataNature = 'TEMPS RÉEL' | 'DIFFÉRÉ' | 'HISTORIQUE' | 'INDICATIF' | 'DÉMO';
export type Category = 'Forex' | 'Métaux' | 'Indices' | 'Matières premières' | 'Crypto' | 'Actions' | 'Obligations';
export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w' | '1M';

export const TIMEFRAMES: { id: Timeframe; label: string; seconds: number }[] = [
  { id: '1m', label: '1 min', seconds: 60 },
  { id: '5m', label: '5 min', seconds: 300 },
  { id: '15m', label: '15 min', seconds: 900 },
  { id: '30m', label: '30 min', seconds: 1800 },
  { id: '1h', label: '1 h', seconds: 3600 },
  { id: '4h', label: '4 h', seconds: 14400 },
  { id: '1d', label: '1 J', seconds: 86400 },
  { id: '1w', label: '1 S', seconds: 604800 },
  { id: '1M', label: '1 M', seconds: 2592000 },
];
export const tfSeconds = (tf: Timeframe) => TIMEFRAMES.find((t) => t.id === tf)!.seconds;

export interface SymbolInfo {
  symbol: string;
  name: string;
  category: Category;
  digits: number;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  changePct: number;
  volume: number | null;
  /** Heure du dernier prix (ms UTC), pas l'heure de réception. */
  time: number;
  source: string;
  nature: DataNature;
}

export interface Candle {
  /** Ouverture de la bougie, secondes UTC. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export type FeedStatus = 'connecté' | 'connexion' | 'reconnexion' | 'déconnecté';

export interface PriceFeed {
  id: string;
  name: string;
  nature: DataNature;
  listSymbols(): SymbolInfo[];
  getHistory(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]>;
  /** Abonnement aux cotations ; renvoie la fonction de désabonnement. */
  subscribe(symbols: string[], onQuote: (q: Quote) => void): () => void;
}

/** Applique une cotation à la dernière bougie (ou en crée une nouvelle si l'intervalle est dépassé). */
export function mergeTick(candles: Candle[], price: number, timeMs: number, tf: Timeframe): Candle[] {
  const sec = tfSeconds(tf);
  const bucket = Math.floor(timeMs / 1000 / sec) * sec;
  const last = candles[candles.length - 1];
  if (last && last.time === bucket) {
    const u = { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
    return [...candles.slice(0, -1), u];
  }
  if (last && bucket < last.time) return candles; // tick en retard : ignoré
  return [...candles, { time: bucket, open: price, high: price, low: price, close: price, volume: null }];
}
