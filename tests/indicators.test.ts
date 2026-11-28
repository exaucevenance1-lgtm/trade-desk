import { describe, expect, it } from 'vitest';
import { mergeTick, type Candle } from '../src/core/feed';
import { DemoFeed } from '../src/core/feeds/demo';
import { atr, bollinger, ema, macd, rsi, sma, vwap } from '../src/core/indicators';

const k = (time: number, o: number, h: number, l: number, c: number, v: number | null = 1): Candle =>
  ({ time, open: o, high: h, low: l, close: c, volume: v });

describe('indicateurs', () => {
  it('SMA 3', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });
  it('EMA 3 amorcée par la SMA', () => {
    // k = 0,5 ; amorce (1+2+3)/3 = 2 ; puis 4×0,5+2×0,5 = 3 ; 5×0,5+3×0,5 = 4
    expect(ema([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });
  it('RSI : hausse continue = 100, plat = 50, cas Wilder', () => {
    expect(rsi([1, 2, 3, 4, 5, 6], 3).slice(3)).toEqual([100, 100, 100]);
    expect(rsi([5, 5, 5, 5, 5], 3)[3]).toBe(50);
    // variations +1, −1, +1 → gain moyen 2/3, perte 1/3 → RS 2 → RSI 66,67
    expect(rsi([10, 11, 10, 11], 3)[3]).toBeCloseTo(66.6667, 3);
  });
  it('Bollinger : bande = moyenne ± 2 écarts-types (population)', () => {
    const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2); // moyenne 5, écart-type 2
    expect(b.mid[7]).toBe(5);
    expect(b.upper[7]).toBe(9);
    expect(b.lower[7]).toBe(1);
  });
  it('ATR Wilder', () => {
    const c = [k(0, 10, 12, 9, 11), k(1, 11, 13, 10, 12), k(2, 12, 12, 8, 9)]; // TR = 3, 3, 4
    expect(atr(c, 2)).toEqual([null, 3, 3.5]);
  });
  it('MACD : ligne = EMA rapide − EMA lente', () => {
    const v = Array.from({ length: 60 }, (_, i) => 100 + i);
    const m = macd(v, 12, 26, 9);
    // série linéaire : écart constant entre EMA 12 et EMA 26 = (26−12)/2 = 7
    expect(m.line[59]).toBeCloseTo(7, 6);
    expect(m.hist[59]).toBeCloseTo(0, 6);
  });
  it('VWAP journalier, réinitialisé à minuit UTC, null sans volume', () => {
    const c = [k(0, 1, 3, 0, 3, 1), k(60, 1, 6, 3, 3, 2), k(86400, 1, 9, 0, 3, 1)]; // TP = 2, 4, 4
    expect(vwap(c)).toEqual([2, (2 + 8) / 3, 4]);
    expect(vwap([k(0, 1, 1, 1, 1, null)])).toEqual([null]);
  });
});

describe('flux démo et fusion des ticks', () => {
  it('toujours marqué DÉMO', () => {
    const f = new DemoFeed(() => 1_795_000_000_000);
    const q = f.quote('XAUUSD');
    expect(q.nature).toBe('DÉMO');
    expect(q.ask).toBeGreaterThan(q.bid);
  });
  it('historique déterministe, ordonné, OHLC cohérent, dernière clôture = prix courant', async () => {
    const f = new DemoFeed(() => 1_795_000_000_000);
    const a = await f.getHistory('BTCUSD', '1h', 300);
    const b = await new DemoFeed(() => 1_795_000_000_000).getHistory('BTCUSD', '1h', 300);
    expect(a).toEqual(b);
    expect(a).toHaveLength(300);
    for (let i = 1; i < a.length; i++) expect(a[i].time - a[i - 1].time).toBe(3600);
    for (const c of a) { expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close)); expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close)); }
    expect(a[299].close).toBe(f.quote('BTCUSD').last);
  });
  it('mergeTick met à jour la bougie courante puis en ouvre une nouvelle', () => {
    let c = [k(0, 10, 10, 10, 10)];
    c = mergeTick(c, 12, 30_000, '1m');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ close: 12, high: 12, low: 10 });
    c = mergeTick(c, 9, 61_000, '1m');
    expect(c).toHaveLength(2);
    expect(c[1]).toMatchObject({ time: 60, open: 9 });
    expect(mergeTick(c, 50, 10_000, '1m')).toBe(c); // tick en retard ignoré
  });
});
