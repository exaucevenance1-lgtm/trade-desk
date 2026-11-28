import { describe, expect, it } from 'vitest';
import { afterFire, canFire, distancePct, evaluate, newState, validateAlert, type PriceAlert } from '../src/core/alerts';
import type { Quote } from '../src/core/feed';
import { dueReminders, nextEvent, type SessionRule } from '../src/core/sessionAlerts';
import { DEFAULT_MARKETS } from '../src/core/sessions';

const T0 = Date.parse('2026-11-30T10:00:00Z');
const alert = (o: Partial<PriceAlert>): PriceAlert => ({
  id: 'a1', symbol: 'XAUUSD', kind: 'touch', sound: 'carillon', notify: ['windows', 'sound'], expiresAt: null,
  repeat: 'once', cooldownMin: 5, active: true, createdAt: T0, lastTriggeredAt: null, triggerCount: 0, ...o,
});
const q = (last: number, t = 0, o: Partial<Quote> = {}): Quote => ({
  symbol: 'XAUUSD', bid: last, ask: last, last, open: last, high: last, low: last, prevClose: last, change: 0, changePct: 0,
  volume: null, time: T0 + t * 1000, source: 'MT5 · XAUUSDm', nature: 'TEMPS RÉEL', ...o,
});
/** Applique une suite de prix et renvoie les indices des cotations qui déclenchent. */
function run(a: PriceAlert, prices: (number | Quote)[]) {
  const st = newState();
  return prices.flatMap((p, i) => (evaluate(a, st, typeof p === 'number' ? q(p, i) : p) ? [i] : []));
}

describe('alertes de niveau', () => {
  it('« atteint » : franchissement dans les deux sens, pas au premier prix déjà au-delà', () => {
    const a = alert({ level: 2650 });
    expect(run(a, [2660, 2655, 2650.5, 2649.9])).toEqual([3]);
    expect(run(a, [2640, 2650])).toEqual([1]);
    expect(run(a, [2650])).toEqual([0]); // touché exactement
    expect(run(a, [2700, 2690])).toEqual([]);
  });
  it('« au-dessus » ne réagit qu’à la hausse, « sous » qu’à la baisse', () => {
    expect(run(alert({ kind: 'above', level: 2650 }), [2640, 2651, 2640, 2655])).toEqual([1, 3]);
    expect(run(alert({ kind: 'below', level: 2650 }), [2640, 2651, 2649])).toEqual([2]);
  });
  it('changement de source : pas de comparaison entre deux sources', () => {
    const a = alert({ kind: 'above', level: 2650 });
    expect(run(a, [q(2640, 0), q(2660, 1, { source: 'Yahoo · GC=F' })])).toEqual([]);
  });
  it('autre symbole ignoré', () => {
    expect(run(alert({ level: 2650 }), [2640, q(2660, 1, { symbol: 'BTCUSD' })])).toEqual([]);
  });
});

describe('zone, variation, volatilité', () => {
  it('retour dans la zone (pas si on y est déjà au départ)', () => {
    const a = alert({ kind: 'zone', low: 2640, high: 2650 });
    expect(run(a, [2645, 2660, 2648, 2649, 2630, 2641])).toEqual([2, 5]);
  });
  it('variation journalière ±1 %, réarmée sous le seuil', () => {
    const a = alert({ kind: 'change', pct: 1, direction: 'both' });
    const c = (pct: number, i: number) => q(2650, i, { changePct: pct });
    expect(run(a, [c(0.5, 0), c(1.1, 1), c(1.3, 2), c(0.2, 3), c(-1.05, 4)])).toEqual([1, 4]);
    expect(run(alert({ kind: 'change', pct: 1, direction: 'up' }), [c(-2, 0), c(1.2, 1)])).toEqual([1]);
  });
  it('volatilité : amplitude ≥ 0,5 % sur 10 min, pas de conclusion sur une fenêtre trop courte', () => {
    const a = alert({ kind: 'volatility', pct: 0.5, windowMin: 10 });
    // une cotation par minute ; amplitude 2640 → 2655 = 0,57 % atteinte à la 6e minute
    const seq = [2640, 2645, 2650, 2652, 2655, 2654, 2653].map((p, i) => q(p, i * 60));
    expect(run(a, seq)).toEqual([5]);
    expect(run(a, [q(2640, 0), q(2700, 60)])).toEqual([]); // 1 min seulement : fenêtre trop courte
  });
});

describe('cycle de vie', () => {
  it('une fois : désactivée après déclenchement', () => {
    const a = afterFire(alert({ level: 1 }), T0);
    expect(a.active).toBe(false);
    expect(canFire(a, T0 + 1)).toBe(false);
  });
  it('répétition avec délai minimal', () => {
    const a = afterFire(alert({ level: 1, repeat: 'repeat', cooldownMin: 5 }), T0);
    expect(a.active).toBe(true);
    expect(canFire(a, T0 + 4 * 60e3)).toBe(false);
    expect(canFire(a, T0 + 5 * 60e3)).toBe(true);
  });
  it('expiration', () => {
    expect(canFire(alert({ level: 1, expiresAt: T0 }), T0 - 1)).toBe(true);
    expect(canFire(alert({ level: 1, expiresAt: T0 }), T0)).toBe(false);
  });
  it('validation des saisies', () => {
    expect(validateAlert({ symbol: 'XAUUSD', kind: 'touch', level: -1 })).toHaveLength(1);
    expect(validateAlert({ symbol: 'XAUUSD', kind: 'zone', low: 10, high: 5 })[0]).toContain('inférieure');
    expect(validateAlert({ symbol: 'XAUUSD', kind: 'above', level: 2650, expiresAt: null })).toEqual([]);
  });
  it('distance au déclenchement', () => {
    expect(distancePct(alert({ level: 2676.5 }), 2650)).toBeCloseTo(1, 9);
    expect(distancePct(alert({ kind: 'zone', low: 2600, high: 2700 }), 2650)).toBe(0);
  });
});

describe('alertes de session', () => {
  const mk = (id: string) => DEFAULT_MARKETS.find((m) => m.id === id)!;
  const rule = (o: Partial<SessionRule>): SessionRule => ({ id: 'r', marketId: 'NYSE', event: 'open', minutesBefore: [60, 30, 15, 5], sound: 'bip', enabled: true, ...o });

  it('prochaine ouverture / fermeture « de séance » (pause de Tokyo ignorée)', () => {
    const t = Date.parse('2026-11-30T01:00:00Z'); // 10:00 à Tokyo, séance du matin
    expect(new Date(nextEvent(mk('TSE'), 'close', t)!).toISOString()).toBe('2026-11-30T06:30:00.000Z'); // pas 02:30 (pause)
    expect(new Date(nextEvent(mk('TSE'), 'open', t)!).toISOString()).toBe('2026-12-01T00:00:00.000Z'); // pas 03:30 (reprise)
  });
  it('NYSE lundi 30/11 : rappels 60/30/15/5 min avant 14:30 UTC (heure d’hiver)', () => {
    const due = dueReminders([rule({})], DEFAULT_MARKETS, Date.parse('2026-11-30T13:00:00Z'), Date.parse('2026-11-30T14:30:00Z'), 3 * 3600e3);
    expect(due.map((d) => d.minutesBefore).sort((a, b) => a - b)).toEqual([5, 15, 30, 60]);
    expect(new Set(due.map((d) => d.key)).size).toBe(4);
  });
  it('heure d’été : le rappel de 30 min passe de 14:00 à 13:00 UTC le 09/03/2026', () => {
    const at = (day: string) => dueReminders([rule({ minutesBefore: [30] })], DEFAULT_MARKETS,
      Date.parse(`${day}T12:00:00Z`), Date.parse(`${day}T15:00:00Z`), 4 * 3600e3)[0];
    expect(at('2026-03-06').eventTime - 30 * 60e3).toBe(Date.parse('2026-03-06T14:00:00Z'));
    expect(at('2026-03-09').eventTime - 30 * 60e3).toBe(Date.parse('2026-03-09T13:00:00Z'));
  });
  it('rappel de fermeture 15 min avant, règle désactivée ignorée', () => {
    const r = rule({ event: 'close', minutesBefore: [15] });
    expect(dueReminders([r], DEFAULT_MARKETS, Date.parse('2026-11-30T20:44:00Z'), Date.parse('2026-11-30T20:46:00Z'))).toHaveLength(1);
    expect(dueReminders([{ ...r, enabled: false }], DEFAULT_MARKETS, Date.parse('2026-11-30T20:44:00Z'), Date.parse('2026-11-30T20:46:00Z'))).toHaveLength(0);
  });
  it('après une mise en veille : pas de rappel envoyé en retard au-delà de 2 min', () => {
    const due = dueReminders([rule({})], DEFAULT_MARKETS, Date.parse('2026-11-30T09:00:00Z'), Date.parse('2026-11-30T14:28:00Z'));
    expect(due).toEqual([]); // le rappel de 14:25 (5 min avant) a plus de 2 min de retard à 14:28 → ignoré
  });
  it('week-end : aucune ouverture samedi', () => {
    expect(dueReminders([rule({})], DEFAULT_MARKETS, Date.parse('2026-11-28T00:00:00Z'), Date.parse('2026-11-28T23:59:00Z'), 86400e3)).toEqual([]);
  });
});
