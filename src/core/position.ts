/**
 * Calculateur de position — fonction pure et déterministe, indépendante de l'interface.
 *
 * Modèle de coûts (documenté, affiché dans l'interface) :
 * - Les prix saisis (entrée, SL, TP) sont des prix de graphique. Le spread est un coût payé une fois,
 *   valorisé comme `spread × valeur d'une unité de prix × lots`.
 * - La commission est un montant aller-retour par lot, en devise du compte.
 * - Si `includeCostsInRisk` est vrai (par défaut), le volume est calculé pour que perte au SL + coûts ≤ risque cible.
 * - Le volume est toujours arrondi VERS LE BAS au pas autorisé.
 */
import { convert, type Currency, type Rate } from './currency';
import { realUnits, type InstrumentSpec } from './instruments';
import { floorToStep, roundTo } from './money';

export type Side = 'BUY' | 'SELL';

export interface PositionInput {
  instrument: InstrumentSpec;
  side: Side;
  balance: number;
  accountCurrency: Currency;
  riskPct: number;
  entry: number;
  stopLoss: number;
  takeProfit?: number | null;
  leverage?: number | null;
  /** Spread en unités de prix (ex. 0,20 $ sur l'or). */
  spread?: number;
  /** Commission aller-retour par lot, en devise du compte. */
  commissionPerLot?: number;
  includeCostsInRisk?: boolean;
  /** Limite de risque par trade définie par l'utilisateur (%). */
  maxRiskPct?: number | null;
  /** R:R minimal souhaité. */
  minRR?: number;
  rates?: Rate[];
}

export type IssueLevel = 'error' | 'warning' | 'info';
export interface Issue {
  level: IssueLevel;
  code: string;
  message: string;
}

export interface PositionResult {
  ok: boolean; // aucune erreur bloquante
  complete: boolean; // toutes les données nécessaires disponibles
  issues: Issue[];
  riskTarget: number | null;
  slDistance: number | null;
  slTicks: number | null;
  slPips: number | null;
  tpDistance: number | null;
  tpTicks: number | null;
  tpPips: number | null;
  /** Valeur d'un mouvement de 1 unité de prix pour 1 lot, en devise du compte. */
  valuePerPricePerLot: number | null;
  /** Perte au SL + coûts pour 1 lot. */
  lossPerLot: number | null;
  rawLots: number | null;
  lots: number | null;
  units: number | null;
  lossAtSL: number | null; // perte brute au SL (hors coûts)
  costs: number | null; // spread + commission
  totalLoss: number | null; // perte au SL + coûts
  actualRiskPct: number | null;
  grossGainAtTP: number | null;
  netGainAtTP: number | null;
  rrGross: number | null;
  rrNet: number | null;
  notional: number | null; // en devise du compte
  marginEstimate: number | null; // en devise du compte, estimation
  conversionPath: string[];
}

const empty = (): PositionResult => ({
  ok: false, complete: false, issues: [], riskTarget: null, slDistance: null, slTicks: null, slPips: null,
  tpDistance: null, tpTicks: null, tpPips: null, valuePerPricePerLot: null, lossPerLot: null, rawLots: null,
  lots: null, units: null, lossAtSL: null, costs: null, totalLoss: null, actualRiskPct: null, grossGainAtTP: null,
  netGainAtTP: null, rrGross: null, rrNet: null, notional: null, marginEstimate: null, conversionPath: [],
});

const finitePos = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

export function calculatePosition(inp: PositionInput): PositionResult {
  const r = empty();
  const spec = inp.instrument;
  const push = (level: IssueLevel, code: string, message: string) => r.issues.push({ level, code, message });
  const spread = inp.spread ?? 0;
  const commission = inp.commissionPerLot ?? 0;
  const includeCosts = inp.includeCostsInRisk ?? true;
  const hasTP = inp.takeProfit !== undefined && inp.takeProfit !== null && Number.isFinite(inp.takeProfit);

  // ---- validation des saisies ----
  if (!finitePos(inp.balance)) push('error', 'BALANCE_INVALID', 'Le solde doit être un nombre positif.');
  if (!finitePos(inp.riskPct)) push('error', 'RISK_INVALID', 'Le pourcentage de risque doit être positif.');
  else if (inp.riskPct > 100) push('error', 'RISK_INVALID', 'Le risque ne peut pas dépasser 100 % du capital.');
  if (!finitePos(inp.entry)) push('error', 'ENTRY_INVALID', "Le prix d'entrée doit être positif.");
  if (!finitePos(inp.stopLoss)) push('error', 'SL_INVALID', 'Le Stop Loss doit être un prix positif.');
  if (hasTP && !finitePos(inp.takeProfit)) push('error', 'TP_INVALID', 'Le Take Profit doit être un prix positif.');
  if (spread < 0 || !Number.isFinite(spread)) push('error', 'SPREAD_INVALID', 'Le spread ne peut pas être négatif.');
  if (commission < 0 || !Number.isFinite(commission)) push('error', 'COMMISSION_INVALID', 'La commission ne peut pas être négative.');
  if (r.issues.some((i) => i.level === 'error')) return r;

  const dir = inp.side === 'BUY' ? 1 : -1;
  if (inp.stopLoss === inp.entry) {
    push('error', 'SL_EQUALS_ENTRY', "Le Stop Loss est égal au prix d'entrée : risque non calculable.");
    return r;
  }
  if ((inp.entry - inp.stopLoss) * dir < 0) {
    push('error', 'SL_WRONG_SIDE', inp.side === 'BUY'
      ? "Pour un BUY, le Stop Loss doit être SOUS le prix d'entrée."
      : "Pour un SELL, le Stop Loss doit être AU-DESSUS du prix d'entrée.");
    return r;
  }
  if (hasTP && ((inp.takeProfit! - inp.entry) * dir <= 0)) {
    push('error', 'TP_WRONG_SIDE', inp.side === 'BUY'
      ? "Pour un BUY, le Take Profit doit être AU-DESSUS du prix d'entrée."
      : "Pour un SELL, le Take Profit doit être SOUS le prix d'entrée.");
    return r;
  }

  // ---- distances ----
  const prec = spec.digits;
  r.slDistance = roundTo(Math.abs(inp.entry - inp.stopLoss), prec);
  r.slTicks = Math.round(r.slDistance / spec.tickSize);
  r.slPips = spec.pipSize ? roundTo(r.slDistance / spec.pipSize, 1) : null;
  if (hasTP) {
    r.tpDistance = roundTo(Math.abs(inp.takeProfit! - inp.entry), prec);
    r.tpTicks = Math.round(r.tpDistance / spec.tickSize);
    r.tpPips = spec.pipSize ? roundTo(r.tpDistance / spec.pipSize, 1) : null;
    r.rrGross = roundTo(r.tpDistance / r.slDistance, 2);
  }
  r.riskTarget = inp.balance * inp.riskPct / 100;

  // ---- valeur d'une unité de prix par lot, convertie en devise du compte ----
  const unitsPerLot = realUnits(spec, 1);
  const conv = convert(unitsPerLot, spec.profitCurrency, inp.accountCurrency, inp.rates);
  if (!conv) {
    push('error', 'MISSING_RATE',
      `Taux de change ${spec.profitCurrency} → ${inp.accountCurrency} indisponible : volume NON calculé (aucune valeur n'est inventée).`);
    r.complete = false;
    return r;
  }
  r.conversionPath = conv.path;
  const vpp = conv.value;
  r.valuePerPricePerLot = vpp;

  const costPerLot = spread * vpp + commission;
  r.lossPerLot = r.slDistance * vpp + (includeCosts ? costPerLot : 0);
  r.rawLots = r.riskTarget / r.lossPerLot;

  let lots = floorToStep(r.rawLots, spec.volumeStep);
  if (lots < spec.volumeMin) {
    push('warning', 'BELOW_MIN_LOT',
      `Le volume calculé (${r.rawLots.toFixed(4)} lot) est inférieur au minimum ${spec.volumeMin}. ` +
      `Avec ${spec.volumeMin} lot, le risque réel dépasse votre cible : élargissez le capital, réduisez le SL ou ne prenez pas ce trade.`);
    lots = spec.volumeMin;
  }
  if (lots > spec.volumeMax) {
    push('warning', 'ABOVE_MAX_LOT', `Volume plafonné au maximum autorisé (${spec.volumeMax} lots).`);
    lots = spec.volumeMax;
  }
  r.lots = lots;
  r.units = roundTo(realUnits(spec, lots), 8);

  r.lossAtSL = r.slDistance * vpp * lots;
  r.costs = costPerLot * lots;
  r.totalLoss = r.lossAtSL + r.costs;
  r.actualRiskPct = r.totalLoss / inp.balance * 100;
  if (hasTP) {
    r.grossGainAtTP = r.tpDistance! * vpp * lots;
    r.netGainAtTP = r.grossGainAtTP - r.costs;
    r.rrNet = r.totalLoss > 0 ? roundTo(r.netGainAtTP / r.totalLoss, 2) : null;
  }

  // ---- notionnel et marge (estimation : le courtier peut appliquer d'autres règles, ex. crypto, news) ----
  const notionalProfitCcy = realUnits(spec, lots) * inp.entry;
  const nConv = convert(notionalProfitCcy, spec.profitCurrency, inp.accountCurrency, inp.rates);
  r.notional = nConv ? nConv.value : null;
  if (finitePos(inp.leverage) && r.notional !== null) {
    r.marginEstimate = r.notional / inp.leverage;
    if (r.marginEstimate > inp.balance) push('warning', 'MARGIN_EXCEEDS_BALANCE', 'La marge estimée dépasse le solde du compte.');
  } else {
    push('info', 'MARGIN_UNKNOWN', 'Marge non estimée : renseignez le levier du compte.');
  }

  // ---- avertissements métier ----
  const limit = inp.maxRiskPct ?? null;
  if (limit !== null && r.actualRiskPct > limit + 1e-9) {
    push('warning', 'RISK_ABOVE_LIMIT', `Risque réel ${r.actualRiskPct.toFixed(2)} % supérieur à votre limite de ${limit} % par trade.`);
  }
  if (inp.riskPct > 5) push('warning', 'RISK_HIGH', 'Risquer plus de 5 % du capital sur un trade expose à une ruine rapide en cas de pertes consécutives.');
  if (spread > 0 && r.slDistance < spread * 3) {
    push('warning', 'SL_TOO_TIGHT', `Le Stop Loss (${r.slDistance}) fait moins de 3 fois le spread (${spread}) : il risque d'être touché par le simple bruit du marché.`);
  }
  const minRR = inp.minRR ?? 1;
  if (r.rrNet !== null && r.rrNet < minRR) {
    push('warning', 'RR_UNFAVORABLE', `Ratio risque/rendement net défavorable (1:${r.rrNet}) : inférieur à 1:${minRR}.`);
  }
  if (!hasTP) push('info', 'NO_TP', 'Aucun Take Profit : gain potentiel et ratio R:R non calculés.');
  if (spec.specStatus !== 'confirmé') {
    push('warning', 'SPEC_UNVERIFIED',
      `Fiche ${spec.symbol} non confirmée sur votre compte : vérifiez dans MT5 (clic droit sur le symbole → Spécification). Résultat ESTIMATIF.`);
  }

  r.ok = !r.issues.some((i) => i.level === 'error');
  r.complete = r.ok && spec.specStatus === 'confirmé';
  return r;
}

/** Inverse BUY/SELL en miroir des niveaux autour de l'entrée (bouton « inverser »). */
export function mirrorSide(inp: Pick<PositionInput, 'side' | 'entry' | 'stopLoss' | 'takeProfit'>, digits: number) {
  const m = (p: number) => roundTo(2 * inp.entry - p, digits);
  return {
    side: (inp.side === 'BUY' ? 'SELL' : 'BUY') as Side,
    entry: inp.entry,
    stopLoss: m(inp.stopLoss),
    takeProfit: inp.takeProfit == null ? inp.takeProfit : m(inp.takeProfit),
  };
}
