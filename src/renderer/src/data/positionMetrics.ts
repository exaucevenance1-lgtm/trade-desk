/**
 * Chiffres d'une position suivie : risque initial, gain potentiel, distances, P&L théorique.
 * Calculés avec la valeur d'un point du moteur de calcul ; null quand une donnée manque (jamais inventée).
 */
import type { Quote } from '@core/feed';
import type { TrackedPosition } from './client';

export interface PositionMetrics {
  initialRisk: number | null; // perte si SL touché, depuis l'entrée (≤ 0 si SL déjà en gain)
  potentialGain: number | null;
  price: number | null;
  pnl: number | null; // P&L théorique au prix actuel
  giveBack: number | null; // ce qui serait rendu entre le prix actuel et le SL
  toSlPct: number | null; // part de la distance initiale restant jusqu'au SL (100 % = à l'entrée)
  toTp: number | null; // distance en prix jusqu'au TP
  rr: number | null;
}

export function positionMetrics(p: TrackedPosition, q: Quote | undefined, vpp: number | null): PositionMetrics {
  const dir = p.side === 'BUY' ? 1 : -1;
  const k = vpp === null ? null : vpp * p.volume;
  const price = q ? q.last : null;
  const slDist = (p.entry - p.stopLoss) * dir;
  return {
    initialRisk: k === null ? null : slDist * k,
    potentialGain: k === null || p.takeProfit === null ? null : (p.takeProfit - p.entry) * dir * k,
    price,
    pnl: k === null || price === null ? null : (price - p.entry) * dir * k,
    giveBack: k === null || price === null ? null : Math.max(0, (price - p.stopLoss) * dir * k),
    toSlPct: price === null || slDist === 0 ? null : (((price - p.stopLoss) * dir) / Math.abs(slDist)) * 100,
    toTp: price === null || p.takeProfit === null ? null : (p.takeProfit - price) * dir,
    rr: p.takeProfit === null || slDist <= 0 ? null : ((p.takeProfit - p.entry) * dir) / slDist,
  };
}
