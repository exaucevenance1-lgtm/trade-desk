/** État et calcul du calculateur de position (partagé entre la page et la fenêtre rapide F2). */
import type { Rate } from '@core/currency';
import { BUILTIN_INSTRUMENTS, findInstrument } from '@core/instruments';
import { calculatePosition, mirrorSide, type Side } from '@core/position';
import { useMemo } from 'react';
import { quoteSymbolOf, useProfile, useRiskSettings, useStore } from '../../data/store';
import { usePersistent } from '../../lib/storage';

export interface CalcState {
  instrument: string;
  side: Side;
  riskPct: number | null;
  entry: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  spread: number | null;
  commission: number | null;
  includeCosts: boolean;
  /** Taux saisis à la main quand aucun flux réel ne les fournit (ex. USDJPY, EURUSD pour XOF). */
  manualRates: Record<string, number | null>;
}

export const EMPTY_CALC: CalcState = {
  instrument: 'XAUUSDc', side: 'BUY', riskPct: 1, entry: null, stopLoss: null, takeProfit: null,
  spread: null, commission: null, includeCosts: true, manualRates: {},
};

/** Paires nécessaires pour convertir la devise de profit vers la devise du compte. */
export function neededPairs(profitCcy: string, accountCcy: string): string[] {
  const acc = accountCcy === 'USC' ? 'USD' : accountCcy === 'XOF' ? 'EUR' : accountCcy;
  if (profitCcy === acc) return [];
  if (profitCcy === 'USD' && acc === 'EUR') return ['EURUSD'];
  if (acc === 'USD') return profitCcy === 'JPY' ? ['USDJPY'] : [`${profitCcy}USD`];
  return [`${acc}USD`, profitCcy === 'JPY' ? 'USDJPY' : `${profitCcy}USD`].filter((p) => p.slice(0, 3) !== p.slice(3));
}

export function useCalculator() {
  const [state, setState] = usePersistent<CalcState>('calc', EMPTY_CALC);
  const [profile, setProfile] = useProfile();
  const [risk] = useRiskSettings();
  const { quotes } = useStore();
  const spec = findInstrument(state.instrument) ?? BUILTIN_INSTRUMENTS[0];
  const quote = quotes[quoteSymbolOf(spec.symbol)];
  const pairs = neededPairs(spec.profitCurrency, profile.currency);

  // seuls les taux issus d'un flux réel ou différé sont utilisés automatiquement ; jamais ceux du mode DÉMO
  const rates = useMemo<Rate[]>(() => pairs.flatMap((p) => {
    const q = quotes[p];
    if (q && q.nature !== 'DÉMO') return [{ pair: p, value: q.last, source: q.source, asOf: new Date(q.time).toISOString() }];
    const m = state.manualRates[p];
    return m && m > 0 ? [{ pair: p, value: m, source: 'saisie manuelle' }] : [];
  }), [pairs.join(), quotes, state.manualRates]);
  const missingPairs = pairs.filter((p) => !rates.some((r) => r.pair === p));

  const ready = profile.balance !== null && state.riskPct !== null && state.entry !== null && state.stopLoss !== null;
  const result = useMemo(() => ready ? calculatePosition({
    instrument: spec, side: state.side, balance: profile.balance!, accountCurrency: profile.currency, riskPct: state.riskPct!,
    entry: state.entry!, stopLoss: state.stopLoss!, takeProfit: state.takeProfit, leverage: profile.leverage,
    spread: state.spread ?? 0, commissionPerLot: state.commission ?? 0, includeCostsInRisk: state.includeCosts,
    maxRiskPct: risk.maxRiskPerTradePct, minRR: risk.minRR, rates,
  }) : null, [ready, spec, state, profile, risk, rates]);

  const set = <K extends keyof CalcState>(k: K, v: CalcState[K]) => setState((s) => ({ ...s, [k]: v }));
  return {
    state, set, setState, profile, setProfile, risk, spec, quote, result, ready, missingPairs,
    invert: () => setState((s) => {
      if (s.entry === null || s.stopLoss === null) return { ...s, side: s.side === 'BUY' ? 'SELL' : 'BUY' };
      const m = mirrorSide({ side: s.side, entry: s.entry, stopLoss: s.stopLoss, takeProfit: s.takeProfit }, spec.digits);
      return { ...s, ...m, takeProfit: m.takeProfit ?? null };
    }),
    clear: () => setState((s) => ({ ...EMPTY_CALC, instrument: s.instrument, riskPct: s.riskPct, manualRates: s.manualRates })),
  };
}
