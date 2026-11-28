/** Chargement des trades et des positions suivies, rafraîchis à chaque modification côté processus principal. */
import type { Trade } from '@core/journal';
import { findInstrument } from '@core/instruments';
import { calculatePosition } from '@core/position';
import { useCallback, useEffect, useState } from 'react';
import { client, type TrackedPosition } from './client';
import type { AccountProfile } from './store';

export function useTrades() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const load = useCallback(async () => setTrades(await client.journal.list()), []);
  useEffect(() => { void load(); return client.journal.onChanged(() => void load()); }, [load]);
  return { trades, reload: load };
}

export function usePositions() {
  const [positions, setPositions] = useState<TrackedPosition[]>([]);
  const load = useCallback(async () => setPositions(await client.positions.list()), []);
  useEffect(() => { void load(); return client.positions.onChanged(() => void load()); }, [load]);
  return { positions, reload: load };
}

/**
 * Valeur d'un mouvement de 1 (prix) pour 1 lot, en devise du compte, via le moteur du calculateur
 * (fiche instrument, compte Cent, conversions). null si la fiche ou un taux manque : jamais inventée.
 */
export function valuePerPoint(instrument: string, profile: AccountProfile): number | null {
  const spec = findInstrument(instrument);
  if (!spec) return null;
  const r = calculatePosition({ instrument: spec, side: 'BUY', balance: 1e9, accountCurrency: profile.currency, riskPct: 1, entry: 100, stopLoss: 99 });
  return r.valuePerPricePerLot;
}
