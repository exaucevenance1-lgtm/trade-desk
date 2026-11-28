/**
 * Gestion du risque et discipline : limites, exposition globale, simulateur de pertes, break-even.
 * Fonctions pures, sans état.
 */
import type { Side } from './position';

export interface RiskLimits {
  maxRiskPerTradePct: number;
  maxDailyLossPct: number;
  maxWeeklyLossPct: number;
  maxOpenPositions: number;
  maxTotalOpenRiskPct: number;
}

export interface RiskState {
  balance: number;
  /** Résultat réalisé du jour (négatif = perte), devise du compte. */
  dailyPnl: number;
  weeklyPnl: number;
  /** Risque restant de chaque position ouverte (montant perdu si tous les SL sont touchés). */
  openRisks: number[];
}

export interface LimitCheck {
  code: string;
  level: 'ok' | 'warning' | 'blocked';
  message: string;
  value: number;
  limit: number;
}

/** Vérifie un nouveau trade (risque `newRisk`, devise du compte) contre les limites du plan. */
export function checkLimits(l: RiskLimits, s: RiskState, newRisk = 0): LimitCheck[] {
  const pct = (x: number) => (s.balance > 0 ? (x / s.balance) * 100 : Infinity);
  const out: LimitCheck[] = [];
  const add = (code: string, value: number, limit: number, label: string, near = 0.8) => {
    const level = value > limit + 1e-9 ? 'blocked' : value >= limit * near ? 'warning' : 'ok';
    out.push({ code, level, value, limit, message: `${label} : ${value.toFixed(2)} / ${limit}` });
  };
  add('TRADE_RISK', pct(newRisk), l.maxRiskPerTradePct, 'Risque du trade (%)', 1);
  add('DAILY_LOSS', pct(Math.max(0, -s.dailyPnl)), l.maxDailyLossPct, 'Perte du jour (%)');
  add('WEEKLY_LOSS', pct(Math.max(0, -s.weeklyPnl)), l.maxWeeklyLossPct, 'Perte de la semaine (%)');
  const positions = s.openRisks.length + (newRisk > 0 ? 1 : 0);
  add('OPEN_POSITIONS', positions, l.maxOpenPositions, 'Positions ouvertes', 1);
  const total = s.openRisks.reduce((a, b) => a + b, 0) + newRisk;
  add('TOTAL_RISK', pct(total), l.maxTotalOpenRiskPct, 'Risque total ouvert (%)');
  return out;
}

/** Évolution du capital après n pertes consécutives. `compound` : risque recalculé sur le capital restant. */
export function losingStreak(balance: number, riskPct: number, n: number, compound = true): number[] {
  const out = [balance];
  let b = balance;
  for (let i = 0; i < n; i++) {
    b -= (compound ? b : balance) * riskPct / 100;
    out.push(Math.max(0, b));
  }
  return out;
}

/** Gain nécessaire (%) pour revenir au capital initial après un drawdown de `ddPct` %. */
export function recoveryNeededPct(ddPct: number): number {
  if (ddPct >= 100) return Infinity;
  return (1 / (1 - ddPct / 100) - 1) * 100;
}

/**
 * Prix de break-even en tenant compte du spread (prix) et de la commission (devise du compte).
 * `valuePerPricePerLot` : valeur d'une unité de prix pour 1 lot, devise du compte (cf. calculatePosition).
 */
export function breakEvenPrice(side: Side, entry: number, lots: number, valuePerPricePerLot: number,
  spread = 0, commissionPerLot = 0): number {
  if (!(lots > 0) || !(valuePerPricePerLot > 0)) throw new Error('volume et valeur du point doivent être positifs');
  const offset = spread + (commissionPerLot * lots) / (valuePerPricePerLot * lots);
  return side === 'BUY' ? entry + offset : entry - offset;
}
