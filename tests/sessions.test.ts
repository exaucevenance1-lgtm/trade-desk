import { describe, expect, it } from 'vitest';
import { DEFAULT_MARKETS, marketState, zonedTimeToUtc } from '../src/core/sessions';

const mk = (id: string) => DEFAULT_MARKETS.find((m) => m.id === id)!;
const iso = (d: Date | null) => d?.toISOString().slice(0, 16);

describe('fuseaux horaires et heure d’été', () => {
  it('zonedTimeToUtc : New York été (UTC−4) et hiver (UTC−5)', () => {
    expect(iso(zonedTimeToUtc(2026, 7, 15, 9, 30, 'America/New_York'))).toBe('2026-07-15T13:30');
    expect(iso(zonedTimeToUtc(2026, 1, 14, 9, 30, 'America/New_York'))).toBe('2026-01-14T14:30');
  });
  it('NYSE : passage à l’heure d’été le 08/03/2026 (ouverture 14:30 → 13:30 UTC)', () => {
    expect(iso(marketState(mk('NYSE'), new Date('2026-03-06T05:00Z')).nextOpen)).toBe('2026-03-06T14:30');
    expect(iso(marketState(mk('NYSE'), new Date('2026-03-09T05:00Z')).nextOpen)).toBe('2026-03-09T13:30');
  });
  it('LSE : passage à l’heure d’été le 29/03/2026 (08:00 → 07:00 UTC)', () => {
    expect(iso(marketState(mk('LSE'), new Date('2026-03-27T01:00Z')).nextOpen)).toBe('2026-03-27T08:00');
    expect(iso(marketState(mk('LSE'), new Date('2026-03-30T01:00Z')).nextOpen)).toBe('2026-03-30T07:00');
  });
  it('ASX en heure d’été australienne : lundi 10:00 AEDT = dimanche 23:00 UTC', () => {
    expect(iso(marketState(mk('ASX'), new Date('2026-11-28T12:00Z')).nextOpen)).toBe('2026-11-29T23:00');
  });
});

describe('statuts', () => {
  it('OUVERT et prochaine fermeture', () => {
    const s = marketState(mk('NYSE'), new Date('2026-07-15T14:00Z'));
    expect(s.status).toBe('OUVERT');
    expect(iso(s.nextClose)).toBe('2026-07-15T20:00');
    expect(s.localTime).toBe('10:00:00');
  });
  it('PRÉ-OUVERTURE 30 min avant', () => {
    const s = marketState(mk('NYSE'), new Date('2026-01-14T14:00Z'));
    expect(s.status).toBe('PRÉ-OUVERTURE');
    expect(s.msToOpen).toBe(30 * 60e3);
  });
  it('PRÉ-FERMETURE 15 min avant la clôture', () => {
    expect(marketState(mk('NYSE'), new Date('2026-07-15T19:45Z')).status).toBe('PRÉ-FERMETURE');
  });
  it('week-end : FERMÉ, réouverture lundi', () => {
    const s = marketState(mk('NYSE'), new Date('2026-11-28T12:00Z'));
    expect(s.status).toBe('FERMÉ');
    expect(iso(s.nextOpen)).toBe('2026-11-30T14:30');
  });
  it('pause de midi à Tokyo', () => {
    const s = marketState(mk('TSE'), new Date('2026-11-30T03:00Z')); // 12:00 JST
    expect(s.status).toBe('PAUSE');
    expect(iso(s.nextOpen)).toBe('2026-11-30T03:30');
  });
  it('jour férié configuré : Thanksgiving 26/11/2026', () => {
    const def = { ...mk('NYSE'), holidays: ['2026-11-26'] };
    const s = marketState(def, new Date('2026-11-26T15:00Z'));
    expect(s.status).toBe('FERMÉ');
    expect(s.holidaysLoaded).toBe(true);
    expect(iso(s.nextOpen)).toBe('2026-11-27T14:30');
  });
  it('sans calendrier de jours fériés, le statut le signale', () => {
    expect(marketState(mk('NYSE'), new Date('2026-11-26T15:00Z')).holidaysLoaded).toBe(false);
  });
});

import { sessionsBetween } from '../src/core/sessions';
describe('sessionsBetween', () => {
  it('Tokyo le lundi 30/11/2026 : deux séances séparées par la pause (UTC)', () => {
    const s = sessionsBetween(mk('TSE'), Date.parse('2026-11-30T00:00Z'), Date.parse('2026-12-01T00:00Z'));
    expect(s.map(([a, b]) => [iso(new Date(a)), iso(new Date(b))])).toEqual([
      ['2026-11-30T00:00', '2026-11-30T02:30'], ['2026-11-30T03:30', '2026-11-30T06:30']]);
  });
  it('rien le samedi', () => {
    expect(sessionsBetween(mk('NYSE'), Date.parse('2026-11-28T00:00Z'), Date.parse('2026-11-29T00:00Z'))).toEqual([]);
  });
});
