/**
 * Lecture des réponses des fournisseurs (fonctions pures, testées avec des réponses réelles enregistrées).
 * Toute réponse incomplète renvoie `null` : jamais de valeur par défaut inventée.
 */
import { tfSeconds, type Candle, type Quote, type Timeframe } from './feed';

const num = (x: unknown): number | null => {
  const n = typeof x === 'string' ? Number(x) : typeof x === 'number' ? x : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Binance flux « <symbole>@ticker » (statistiques glissantes sur 24 h). */
export function parseBinanceTicker(raw: unknown): Omit<Quote, 'symbol' | 'source'> & { ticker: string } | null {
  const m = raw as Record<string, unknown> & { data?: Record<string, unknown> };
  const d = (m && typeof m === 'object' && m.data ? m.data : m) as Record<string, unknown>;
  if (!d || d.e !== '24hrTicker' || typeof d.s !== 'string') return null;
  const last = num(d.c), open = num(d.o), high = num(d.h), low = num(d.l), bid = num(d.b), ask = num(d.a);
  const change = num(d.p), pct = num(d.P), vol = num(d.v), t = num(d.E);
  if ([last, open, high, low, change, pct, t].some((x) => x === null)) return null;
  return {
    ticker: d.s, last: last!, bid: bid ?? last!, ask: ask ?? last!, open: open!, high: high!, low: low!,
    prevClose: open!, change: change!, changePct: pct!, volume: vol, time: t!, nature: 'TEMPS RÉEL',
  };
}

/** Binance REST /api/v3/klines. */
export function parseBinanceKlines(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((k) => {
    if (!Array.isArray(k)) return [];
    const [t, o, h, l, c, v] = [num(k[0]), num(k[1]), num(k[2]), num(k[3]), num(k[4]), num(k[5])];
    if ([t, o, h, l, c].some((x) => x === null)) return [];
    return [{ time: Math.floor(t! / 1000), open: o!, high: h!, low: l!, close: c!, volume: v }];
  });
}

interface YahooMeta {
  symbol: string; regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number;
  regularMarketDayHigh?: number; regularMarketDayLow?: number; regularMarketVolume?: number; regularMarketTime?: number;
}

/** Yahoo /v8/finance/chart : cotation (méta) + bougies. Le prix d'ouverture du jour vient de la première bougie du jour. */
export function parseYahooChart(raw: unknown): { quote: Omit<Quote, 'symbol' | 'source'> & { ticker: string } | null; candles: Candle[] } {
  const r = (raw as { chart?: { result?: unknown[] } })?.chart?.result?.[0] as
    { meta?: YahooMeta; timestamp?: number[]; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[]; volume?: (number | null)[] }[] } } | undefined;
  if (!r?.meta) return { quote: null, candles: [] };
  const q = r.indicators?.quote?.[0] ?? {};
  const ts = r.timestamp ?? [];
  const candles: Candle[] = ts.flatMap((t, i) => {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (o == null || h == null || l == null || c == null) return [];
    return [{ time: t, open: o, high: h, low: l, close: c, volume: q.volume?.[i] ?? null }];
  });
  const m = r.meta;
  const last = num(m.regularMarketPrice), prev = num(m.chartPreviousClose ?? m.previousClose), time = num(m.regularMarketTime);
  if (last === null || prev === null || time === null) return { quote: null, candles };
  const dayStart = candles.length ? Math.floor(candles[candles.length - 1].time / 86400) * 86400 : null;
  const firstToday = dayStart !== null ? candles.find((c) => c.time >= dayStart) : undefined;
  return {
    quote: {
      ticker: m.symbol, last, bid: last, ask: last, open: firstToday?.open ?? prev,
      high: num(m.regularMarketDayHigh) ?? last, low: num(m.regularMarketDayLow) ?? last, prevClose: prev,
      change: last - prev, changePct: ((last - prev) / prev) * 100, volume: num(m.regularMarketVolume),
      time: time * 1000, nature: 'DIFFÉRÉ',
    },
    candles,
  };
}

/** Regroupe des bougies vers une unité de temps plus longue (ex. 1 h → 4 h), alignée sur l'époque UTC. */
export function aggregate(c: Candle[], tf: Timeframe): Candle[] {
  const sec = tfSeconds(tf);
  const out: Candle[] = [];
  for (const k of c) {
    const b = Math.floor(k.time / sec) * sec;
    const last = out[out.length - 1];
    if (last && last.time === b) {
      last.high = Math.max(last.high, k.high);
      last.low = Math.min(last.low, k.low);
      last.close = k.close;
      last.volume = last.volume === null || k.volume === null ? null : last.volume + k.volume;
    } else out.push({ ...k, time: b });
  }
  return out;
}
