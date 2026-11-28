/**
 * Fiches instruments. Aucune valeur n'est supposée commune à tous les actifs.
 *
 * Convention compte Cent (Exness) : MT5 affiche la même taille de contrat que le compte Standard
 * (100 pour l'or), mais 1 lot cent = 0,01 lot standard. On le modélise par `centSymbol: true`
 * → exposition réelle = lots × contractSize × 0,01, résultat réel en devise de profit.
 */
import type { Currency } from './currency';

export type InstrumentType = 'forex' | 'metal' | 'index' | 'crypto' | 'stock' | 'commodity';

export type SpecStatus =
  | 'confirmé' // lu dans la fiche MT5 du compte, ou saisi par l'utilisateur depuis cette fiche
  | 'à vérifier'; // valeur documentée mais non confirmée sur le compte de l'utilisateur

export interface InstrumentSpec {
  symbol: string;
  name: string;
  type: InstrumentType;
  digits: number;
  tickSize: number;
  /** Taille du contrat telle qu'affichée dans MT5 (unités de l'actif de base par lot). */
  contractSize: number;
  /** Symbole de compte Cent : exposition réelle = contrat × 0,01. */
  centSymbol: boolean;
  baseCurrency: Currency | null; // null pour un actif non monétaire (or : XAU)
  profitCurrency: Currency;
  marginCurrency: Currency;
  /** Taille du pip pour l'affichage (forex) ; null si la notion n'est pas standard (or, crypto, indices). */
  pipSize: number | null;
  volumeMin: number;
  volumeStep: number;
  volumeMax: number;
  /** Unité de quantité affichée : « oz », « BTC », « contrats »… */
  unitLabel: string;
  specStatus: SpecStatus;
  specSource: string;
}

const EXNESS_CENT_SRC = "Centre d'aide Exness « Compte Standard Cent » (1 lot cent = 0,01 lot standard), contrat repris de la fiche MT5 Standard";

export const BUILTIN_INSTRUMENTS: InstrumentSpec[] = [
  {
    symbol: 'XAUUSDc', name: 'Or / Dollar US (Cent)', type: 'metal', digits: 3, tickSize: 0.001, contractSize: 100,
    centSymbol: true, baseCurrency: null, profitCurrency: 'USD', marginCurrency: 'USD', pipSize: null,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'oz',
    specStatus: 'à vérifier', specSource: `${EXNESS_CENT_SRC} ; XAUUSDm confirmé MT5 le 26/11/2026`,
  },
  {
    symbol: 'BTCUSDc', name: 'Bitcoin / Dollar US (Cent)', type: 'crypto', digits: 2, tickSize: 0.01, contractSize: 1,
    centSymbol: true, baseCurrency: 'BTC', profitCurrency: 'USD', marginCurrency: 'USD', pipSize: null,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'BTC',
    specStatus: 'à vérifier', specSource: `${EXNESS_CENT_SRC} ; BTCUSDm confirmé MT5 le 28/11/2026 (contrat 1)`,
  },
  {
    symbol: 'XAUUSDm', name: 'Or / Dollar US (Standard)', type: 'metal', digits: 3, tickSize: 0.001, contractSize: 100,
    centSymbol: false, baseCurrency: null, profitCurrency: 'USD', marginCurrency: 'USD', pipSize: null,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'oz',
    specStatus: 'confirmé', specSource: 'Fiche MT5 Exness-MT5Trial9, 26/11/2026',
  },
  {
    symbol: 'BTCUSDm', name: 'Bitcoin / Dollar US (Standard)', type: 'crypto', digits: 2, tickSize: 0.01, contractSize: 1,
    centSymbol: false, baseCurrency: 'BTC', profitCurrency: 'USD', marginCurrency: 'USD', pipSize: null,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'BTC',
    specStatus: 'confirmé', specSource: 'Fiche MT5 Exness-MT5Trial9, 28/11/2026',
  },
  {
    symbol: 'EURUSDc', name: 'Euro / Dollar US (Cent)', type: 'forex', digits: 5, tickSize: 0.00001, contractSize: 100000,
    centSymbol: true, baseCurrency: 'EUR', profitCurrency: 'USD', marginCurrency: 'EUR', pipSize: 0.0001,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'EUR',
    specStatus: 'à vérifier', specSource: EXNESS_CENT_SRC,
  },
  {
    symbol: 'GBPUSDc', name: 'Livre / Dollar US (Cent)', type: 'forex', digits: 5, tickSize: 0.00001, contractSize: 100000,
    centSymbol: true, baseCurrency: 'GBP', profitCurrency: 'USD', marginCurrency: 'GBP', pipSize: 0.0001,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'GBP',
    specStatus: 'à vérifier', specSource: EXNESS_CENT_SRC,
  },
  {
    symbol: 'USDJPYc', name: 'Dollar US / Yen (Cent)', type: 'forex', digits: 3, tickSize: 0.001, contractSize: 100000,
    centSymbol: true, baseCurrency: 'USD', profitCurrency: 'JPY', marginCurrency: 'USD', pipSize: 0.01,
    volumeMin: 0.01, volumeStep: 0.01, volumeMax: 200, unitLabel: 'USD',
    specStatus: 'à vérifier', specSource: EXNESS_CENT_SRC,
  },
];

export function findInstrument(symbol: string, list: InstrumentSpec[] = BUILTIN_INSTRUMENTS): InstrumentSpec | undefined {
  return list.find((i) => i.symbol.toLowerCase() === symbol.toLowerCase());
}

/** Exposition réelle (unités de l'actif) pour un volume en lots. */
export function realUnits(spec: InstrumentSpec, lots: number): number {
  return lots * spec.contractSize * (spec.centSymbol ? 0.01 : 1);
}

/** Contrôles de cohérence d'une fiche (utilisé aussi quand l'utilisateur en saisit une). */
export function validateSpec(s: InstrumentSpec): string[] {
  const e: string[] = [];
  if (!(s.tickSize > 0)) e.push('taille du tick invalide');
  if (!(s.contractSize > 0)) e.push('taille de contrat invalide');
  if (!(s.volumeMin > 0)) e.push('volume minimal invalide');
  if (!(s.volumeStep > 0)) e.push('pas de volume invalide');
  if (!(s.volumeMax >= s.volumeMin)) e.push('volume maximal inférieur au minimum');
  if (!Number.isInteger(s.digits) || s.digits < 0) e.push('nombre de décimales invalide');
  else if (Math.abs(s.tickSize - 10 ** -s.digits) > 1e-12 && s.tickSize < 10 ** -s.digits) e.push('tick plus fin que les décimales');
  return e;
}
