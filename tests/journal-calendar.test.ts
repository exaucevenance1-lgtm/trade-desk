import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { categorize, CalendarError, dueEventReminders, filterEvents, parseCalendar, type EventRule } from '../src/core/calendar';
import { computeStats, dayKey, equityCurve, groupBy, rMultiple, statsCsv, tradeResult, tradesCsv, type Trade } from '../src/core/journal';

const T = (o: Partial<Trade>): Trade => ({
  id: Math.random().toString(36), symbol: 'XAUUSDc', side: 'BUY', entry: 2650, stopLoss: 2640, takeProfit: 2680, exit: 2680, volume: 0.02,
  openedAt: Date.parse('2026-11-02T09:00:00Z'), closedAt: Date.parse('2026-11-02T12:00:00Z'), result: 60, currency: 'USC',
  strategy: 'Order block', comment: '', screenshots: [], ...o,
});
const day = (d: string, h = 12) => Date.parse(`2026-11-${d}T${String(h).padStart(2, '0')}:00:00Z`);

describe('statistiques du journal (cas calculés à la main)', () => {
  const trades = [
    T({ result: 60, closedAt: day('02') }),                                  // +60
    T({ result: -20, exit: 2640, closedAt: day('02', 15) }),                 // −20  → jour 02 : +40
    T({ result: -20, exit: 2640, closedAt: day('03') }),                     // −20
    T({ result: -25, exit: 2637.5, closedAt: day('04') }),                   // −25  → pire jour 04
    T({ result: 0, exit: 2650, closedAt: day('05') }),                       // équilibre
    T({ result: 90, exit: 2695, closedAt: day('06'), strategy: 'Fibonacci', symbol: 'BTCUSDc' }), // +90 → meilleur jour
    T({ result: null, exit: null, closedAt: null }),                         // ouvert : ignoré
  ];
  const s = computeStats(trades, 1000, 'UTC');
  it('comptes, win rate (équilibre exclu), profit factor', () => {
    expect([s.total, s.wins, s.losses, s.breakeven]).toEqual([6, 2, 3, 1]);
    expect(s.winRate).toBeCloseTo(40, 9);                 // 2 / 5
    expect(s.grossProfit).toBe(150);
    expect(s.grossLoss).toBe(65);
    expect(s.profitFactor).toBeCloseTo(150 / 65, 9);
    expect(s.net).toBe(85);
    expect(s.avgWin).toBe(75);
    expect(s.avgLoss).toBeCloseTo(65 / 3, 9);
    expect(s.expectancy).toBeCloseTo(85 / 6, 9);
  });
  it('meilleure / pire journée, drawdown, pertes consécutives', () => {
    expect(s.bestDay).toEqual({ day: '2026-11-06', result: 90 });
    expect(s.worstDay).toEqual({ day: '2026-11-04', result: -25 });
    // capital : 1000 → 1060 (sommet) → 1040 → 1020 → 995 → 995 → 1085 ; drawdown 65, soit 65/1060
    expect(s.maxDrawdown).toBe(65);
    expect(s.maxDrawdownPct).toBeCloseTo((65 / 1060) * 100, 9);
    expect(s.maxConsecutiveLosses).toBe(3);
  });
  it('R multiple : +60 pour 20 de risque = 3 R', () => {
    expect(rMultiple(T({}))).toBeCloseTo(3, 9);
    expect(rMultiple(T({ result: -20, exit: 2640 }))).toBeCloseTo(-1, 9);
    expect(rMultiple(T({ stopLoss: null }))).toBeNull();
  });
  it('aucun trade : rien d’inventé', () => {
    const e = computeStats([], 1000);
    expect([e.winRate, e.profitFactor, e.avgWin, e.bestDay, e.expectancy]).toEqual([null, null, null, null, null]);
  });
  it('aucune perte : profit factor non défini (pas « infini »)', () => {
    expect(computeStats([T({})]).profitFactor).toBeNull();
  });
  it('courbe de capital, regroupements par actif et stratégie', () => {
    expect(equityCurve(trades, 1000).map((p) => p.equity)).toEqual([1000, 1060, 1040, 1020, 995, 995, 1085]);
    expect(Object.fromEntries(groupBy(trades, (t) => t.symbol))).toEqual({ XAUUSDc: -5, BTCUSDc: 90 });
    expect(Object.fromEntries(groupBy(trades, (t) => t.strategy))).toEqual({ 'Order block': -5, Fibonacci: 90 });
  });
  it('jour selon le fuseau : 23:30 UTC = lendemain à Lagos (UTC+1)', () => {
    expect(dayKey(Date.parse('2026-11-02T23:30:00Z'), 'UTC')).toBe('2026-11-02');
    expect(dayKey(Date.parse('2026-11-02T23:30:00Z'), 'Africa/Lagos')).toBe('2026-11-03');
  });
  it('résultat calculé depuis les prix (compte Cent : 100 USC par $ et par lot)', () => {
    expect(tradeResult('BUY', 2650, 2680, 0.02, 100)).toBeCloseTo(60, 9);
    expect(tradeResult('SELL', 2650, 2660, 0.02, 100, 0.4)).toBeCloseTo(-20.4, 9);
  });
  it('CSV : BOM, « ; », virgule décimale, guillemets échappés', () => {
    const csv = tradesCsv([T({ id: 'x1', comment: 'entrée "propre"; patiente', result: 60.5 })]);
    expect(csv.startsWith('﻿Identifiant;Actif;Sens')).toBe(true);
    expect(csv).toContain(';60,5;USC;');
    expect(csv).toContain('"entrée ""propre""; patiente"');
    expect(statsCsv(s, 'USC')).toContain('Win rate (%);40');
  });
});

describe('calendrier économique (réponse réelle enregistrée)', () => {
  const ev = parseCalendar(readFileSync('tests/fixtures/ff-calendar-week.json', 'utf8'));
  it('lecture complète, tri chronologique, aucune valeur réelle inventée', () => {
    expect(ev.length).toBe(77);
    for (let i = 1; i < ev.length; i++) expect(ev[i].time).toBeGreaterThanOrEqual(ev[i - 1].time);
    expect(ev.every((e) => e.actual === null)).toBe(true);
    const pce = ev.find((e) => e.title === 'Core PCE Price Index m/m')!;
    expect(pce).toMatchObject({ currency: 'USD', flag: 'US', impact: 'élevé', category: 'Inflation', forecast: '0.3%', previous: '0.3%' });
    expect(new Date(pce.time).toISOString()).toBe('2026-11-25T13:30:00.000Z'); // 08:30 New York (UTC−5)
  });
  it('page « Rate Limited » et réponse illisible : erreur explicite', () => {
    expect(() => parseCalendar(readFileSync('tests/fixtures/ff-rate-limited.html', 'utf8'))).toThrow(/Limite de requêtes/);
    expect(() => parseCalendar('{"a":1}')).toThrow(CalendarError);
  });
  it('classement des événements', () => {
    expect(categorize('Non-Farm Employment Change')).toBe('Emploi / NFP');
    expect(categorize('Federal Funds Rate')).toBe('Taux d’intérêt');
    expect(categorize('FOMC Meeting Minutes')).toBe('Banque centrale');
    expect(categorize('Fed Chair Powell Speaks')).toBe('Discours');
    expect(categorize('Unemployment Rate')).toBe('Chômage');
    expect(categorize('ISM Manufacturing PMI')).toBe('PMI');
    expect(categorize('Prelim GDP q/q')).toBe('PIB');
    expect(categorize('Core Retail Sales m/m')).toBe('Ventes au détail');
  });
  it('filtres par devise, importance, recherche', () => {
    expect(filterEvents(ev, { currencies: ['USD'], impacts: ['élevé'] }).every((e) => e.currency === 'USD' && e.impact === 'élevé')).toBe(true);
    expect(filterEvents(ev, { search: 'pce' }).length).toBeGreaterThan(0);
  });
  it('rappels 60/30/15/5 min avant un événement USD à fort impact', () => {
    const rule: EventRule = { id: 'r', currencies: ['USD'], impacts: ['élevé'], minutesBefore: [60, 30, 15, 5], sound: 'bip', enabled: true };
    const t = Date.parse('2026-11-25T13:30:00Z');
    const due = dueEventReminders(ev, [rule], t - 61 * 60e3, t - 4 * 60e3, 3600e3);
    const pce = due.filter((d) => d.event.title === 'Core PCE Price Index m/m').map((d) => d.minutesBefore).sort((a, b) => a - b);
    expect(pce).toEqual([5, 15, 30, 60]);
    expect(dueEventReminders(ev, [{ ...rule, enabled: false }], t - 61 * 60e3, t, 3600e3)).toEqual([]);
  });
});
