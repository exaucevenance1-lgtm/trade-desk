/**
 * Journal de trading : statistiques calculées UNIQUEMENT à partir des trades enregistrés (fonctions pures).
 * Résultat d'un trade = montant net en devise du compte, saisi ou calculé à la clôture (jamais estimé ici).
 * Jours et mois : dans le fuseau donné (par défaut celui de l'ordinateur).
 */
import type { Side } from './position';

export interface Trade {
  id: string;
  symbol: string;
  side: Side;
  entry: number;
  stopLoss: number | null;
  takeProfit: number | null;
  exit: number | null;
  volume: number;
  openedAt: number;
  closedAt: number | null;
  /** Résultat net (devise du compte). null = trade encore ouvert. */
  result: number | null;
  currency: string;
  strategy: string;
  comment: string;
  screenshots: string[];
  tags?: string[];
}

export interface Stats {
  total: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  grossProfit: number;
  grossLoss: number; // positif
  net: number;
  profitFactor: number | null; // null si aucune perte (non défini)
  avgWin: number | null;
  avgLoss: number | null; // positif
  expectancy: number | null;
  /** R moyen des trades ayant un Stop Loss (gain ÷ risque initial). */
  avgR: number | null;
  bestDay: { day: string; result: number } | null;
  worstDay: { day: string; result: number } | null;
  maxDrawdown: number; // positif, devise du compte
  maxDrawdownPct: number | null; // par rapport au sommet de capital (si capital initial connu)
  maxConsecutiveLosses: number;
}

const dayFmt = new Map<string, Intl.DateTimeFormat>();
export function dayKey(ms: number, tz?: string): string {
  const k = tz ?? '';
  let f = dayFmt.get(k);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); dayFmt.set(k, f); }
  return f.format(ms);
}
export const monthKey = (ms: number, tz?: string) => dayKey(ms, tz).slice(0, 7);

export const closed = (t: Trade[]) => t.filter((x) => x.result !== null && x.closedAt !== null).sort((a, b) => a.closedAt! - b.closedAt!);

/** R réalisé = résultat ÷ risque initial, le risque étant |entrée − SL| × (|résultat| / |sortie − entrée|) — si les prix le permettent. */
export function rMultiple(t: Trade): number | null {
  if (t.result === null || t.stopLoss === null || t.exit === null || t.exit === t.entry) return null;
  const perPoint = Math.abs(t.result) / Math.abs(t.exit - t.entry);
  const risk = Math.abs(t.entry - t.stopLoss) * perPoint;
  return risk > 0 ? t.result / risk : null;
}

export function groupBy(trades: Trade[], key: (t: Trade) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of closed(trades)) m.set(key(t), (m.get(key(t)) ?? 0) + t.result!);
  return m;
}

/** Courbe de capital : point de départ puis un point par trade clôturé. */
export function equityCurve(trades: Trade[], startBalance = 0): { time: number; equity: number }[] {
  const c = closed(trades);
  const out = [{ time: c.length ? c[0].closedAt! - 1 : 0, equity: startBalance }];
  let e = startBalance;
  for (const t of c) { e += t.result!; out.push({ time: t.closedAt!, equity: e }); }
  return out;
}

export function computeStats(trades: Trade[], startBalance: number | null = null, tz?: string): Stats {
  const c = closed(trades);
  const wins = c.filter((t) => t.result! > 0), losses = c.filter((t) => t.result! < 0);
  const grossProfit = wins.reduce((s, t) => s + t.result!, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.result!, 0);
  const net = grossProfit - grossLoss;
  const decided = wins.length + losses.length;

  const days = groupBy(trades, (t) => dayKey(t.closedAt!, tz));
  let bestDay: Stats['bestDay'] = null, worstDay: Stats['worstDay'] = null;
  for (const [day, result] of days) {
    if (!bestDay || result > bestDay.result) bestDay = { day, result };
    if (!worstDay || result < worstDay.result) worstDay = { day, result };
  }

  // drawdown maximal sur la courbe de capital
  let peak = startBalance ?? 0, eq = startBalance ?? 0, dd = 0, ddPct: number | null = startBalance !== null ? 0 : null;
  let streak = 0, maxStreak = 0;
  for (const t of c) {
    eq += t.result!;
    if (eq > peak) peak = eq;
    dd = Math.max(dd, peak - eq);
    if (ddPct !== null && peak > 0) ddPct = Math.max(ddPct, ((peak - eq) / peak) * 100);
    streak = t.result! < 0 ? streak + 1 : 0;
    maxStreak = Math.max(maxStreak, streak);
  }
  const rs = c.map(rMultiple).filter((r): r is number => r !== null);

  return {
    total: c.length, wins: wins.length, losses: losses.length, breakeven: c.length - decided,
    winRate: decided ? (wins.length / decided) * 100 : null,
    grossProfit, grossLoss, net,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    avgWin: wins.length ? grossProfit / wins.length : null,
    avgLoss: losses.length ? grossLoss / losses.length : null,
    expectancy: c.length ? net / c.length : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    bestDay, worstDay, maxDrawdown: dd, maxDrawdownPct: ddPct, maxConsecutiveLosses: maxStreak,
  };
}

/** Résultat d'un trade à partir des prix (même moteur que le calculateur) : mouvement × valeur d'un point par lot × lots − frais. */
export function tradeResult(side: Side, entry: number, exit: number, lots: number, valuePerPricePerLot: number, costs = 0): number {
  return (side === 'BUY' ? exit - entry : entry - exit) * valuePerPricePerLot * lots - costs;
}

// ---------- export CSV (séparateur « ; », virgule décimale : ouverture directe dans Excel français) ----------
const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(header: string[], rows: unknown[][]): string {
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
export function tradesCsv(trades: Trade[]): string {
  const iso = (ms: number | null) => (ms === null ? '' : new Date(ms).toISOString());
  return toCsv(
    ['Identifiant', 'Actif', 'Sens', 'Entrée', 'Stop Loss', 'Take Profit', 'Sortie', 'Volume (lots)', 'Ouverture (UTC)', 'Clôture (UTC)', 'Résultat', 'Devise', 'R', 'Stratégie', 'Commentaire'],
    trades.map((t) => [t.id, t.symbol, t.side, t.entry, t.stopLoss, t.takeProfit, t.exit, t.volume, iso(t.openedAt), iso(t.closedAt),
      t.result, t.currency, rMultiple(t) === null ? null : Number(rMultiple(t)!.toFixed(2)), t.strategy, t.comment]),
  );
}
export function statsCsv(s: Stats, currency: string): string {
  const n = (x: number | null, d = 2) => (x === null ? 'non défini' : Number(x.toFixed(d)));
  return toCsv(['Statistique', 'Valeur'], [
    ['Trades clôturés', s.total], ['Gagnants', s.wins], ['Perdants', s.losses], ['À l’équilibre', s.breakeven],
    ['Win rate (%)', n(s.winRate)], ['Profit factor', n(s.profitFactor)], [`Gain moyen (${currency})`, n(s.avgWin)],
    [`Perte moyenne (${currency})`, n(s.avgLoss)], [`Résultat net (${currency})`, n(s.net)], [`Espérance par trade (${currency})`, n(s.expectancy)],
    ['R moyen', n(s.avgR)], [`Drawdown maximal (${currency})`, n(s.maxDrawdown)], ['Drawdown maximal (%)', n(s.maxDrawdownPct)],
    ['Pertes consécutives max', s.maxConsecutiveLosses],
    ['Meilleure journée', s.bestDay ? `${s.bestDay.day} : ${n(s.bestDay.result)}` : ''], ['Pire journée', s.worstDay ? `${s.worstDay.day} : ${n(s.worstDay.result)}` : ''],
  ]);
}
