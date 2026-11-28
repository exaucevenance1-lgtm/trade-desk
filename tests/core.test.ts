/**
 * Cas de référence calculés à la main (le détail du calcul est en commentaire de chaque test).
 */
import { describe, expect, it } from 'vitest';
import { convert, XOF_PER_EUR } from '../src/core/currency';
import { findInstrument } from '../src/core/instruments';
import { floorToStep, roundTo } from '../src/core/money';
import { calculatePosition, mirrorSide, type PositionInput } from '../src/core/position';
import { breakEvenPrice, checkLimits, losingStreak, recoveryNeededPct } from '../src/core/risk';

const XAUc = findInstrument('XAUUSDc')!;
const XAUm = findInstrument('XAUUSDm')!;
const BTCc = findInstrument('BTCUSDc')!;
const EURc = findInstrument('EURUSDc')!;
const JPYc = findInstrument('USDJPYc')!;
const base = (o: Partial<PositionInput>): PositionInput => ({
  instrument: XAUm, side: 'BUY', balance: 1000, accountCurrency: 'USD', riskPct: 2,
  entry: 2650, stopLoss: 2640, takeProfit: 2680, ...o,
});
const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);

describe('arrondis', () => {
  it('floorToStep évite le piège 0,29/0,01 = 28,999…', () => {
    expect(floorToStep(0.29, 0.01)).toBe(0.29);
    expect(floorToStep(0.07, 0.01)).toBe(0.07);
    expect(floorToStep(0.0199, 0.01)).toBe(0.01);
    expect(floorToStep(1.23456, 0.001)).toBe(1.234);
  });
  it('roundTo', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(-2.5, 0)).toBe(-3);
  });
});

describe('conversions', () => {
  it('USD → USC ×100 et retour', () => {
    expect(convert(1, 'USD', 'USC')!.value).toBe(100);
    expect(convert(250, 'USC', 'USD')!.value).toBe(2.5);
  });
  it('EUR → XOF parité fixe 655,957', () => {
    expect(convert(1, 'EUR', 'XOF')!.value).toBe(XOF_PER_EUR);
  });
  it('USD → XOF via EURUSD', () => {
    // 1 USD = 1/1,10 EUR = 596,3245… XOF
    expect(convert(1, 'USD', 'XOF', [{ pair: 'EURUSD', value: 1.1, source: 't' }])!.value).toBeCloseTo(596.324545, 5);
  });
  it('triangulation GBP → JPY via USD', () => {
    const rates = [{ pair: 'GBPUSD', value: 1.25, source: 't' }, { pair: 'USDJPY', value: 150, source: 't' }];
    expect(convert(1, 'GBP', 'JPY', rates)!.value).toBeCloseTo(187.5, 9);
  });
  it('taux manquant → null (jamais de valeur inventée)', () => {
    expect(convert(1, 'JPY', 'USD')).toBeNull();
  });
});

describe('calculateur — exemple du cahier des charges', () => {
  it('Standard USD : 1000 $, 2 %, 2650 / 2640 / 2680 sur XAUUSDm', () => {
    // risque 20 $ ; 1 lot = 100 oz → 100 $ par $ ; perte/lot = 10 × 100 = 1000 $ → 0,02 lot
    const r = calculatePosition(base({}));
    expect(r.ok).toBe(true);
    expect(r.riskTarget).toBe(20);
    expect(r.slDistance).toBe(10);
    expect(r.tpDistance).toBe(30);
    expect(r.lots).toBe(0.02);
    expect(r.units).toBe(2);
    expect(r.totalLoss).toBeCloseTo(20, 9);
    expect(r.grossGainAtTP).toBeCloseTo(60, 9);
    expect(r.rrGross).toBe(3);
    expect(r.complete).toBe(true);
  });
  it('Compte Cent : 1000 USC (= 10 $), 2 %, mêmes niveaux sur XAUUSDc', () => {
    // risque 20 USC ; 1 lot cent = 1 oz → 1 $ = 100 USC par $ ; perte/lot = 10 × 100 = 1000 USC → 0,02 lot (0,02 oz réelle)
    const r = calculatePosition(base({ instrument: XAUc, accountCurrency: 'USC' }));
    expect(r.ok).toBe(true);
    expect(r.valuePerPricePerLot).toBe(100);
    expect(r.lots).toBe(0.02);
    expect(r.units).toBe(0.02);
    expect(r.totalLoss).toBeCloseTo(20, 9);
    expect(r.grossGainAtTP).toBeCloseTo(60, 9);
    expect(r.complete).toBe(false); // fiche XAUUSDc non confirmée
    expect(codes(r)).toContain('SPEC_UNVERIFIED');
  });
});

describe('calculateur — compte Cent, or et BTC', () => {
  it('XAUUSDc avec spread inclus dans le risque', () => {
    // 2000 USC, 1 % = 20 USC ; SL 5 $ + spread 0,20 → 5,2 × 100 = 520 USC/lot → 0,0384 → 0,03 lot ; risque réel 15,6 USC
    const r = calculatePosition(base({ instrument: XAUc, accountCurrency: 'USC', balance: 2000, riskPct: 1,
      entry: 2650, stopLoss: 2645, takeProfit: 2660, spread: 0.2 }));
    expect(r.lossPerLot).toBeCloseTo(520, 9);
    expect(r.lots).toBe(0.03);
    expect(r.lossAtSL).toBeCloseTo(15, 9);
    expect(r.costs).toBeCloseTo(0.6, 9);
    expect(r.totalLoss).toBeCloseTo(15.6, 9);
    expect(r.actualRiskPct).toBeCloseTo(0.78, 9);
    expect(r.netGainAtTP).toBeCloseTo(29.4, 9); // 10 × 100 × 0,03 − 0,6
  });
  it('BTCUSDc : 2000 USC, 2 %, SL à 1000 $', () => {
    // contrat 1 × 0,01 = 0,01 BTC/lot → 0,01 $ = 1 USC par $ ; perte/lot = 1000 USC ; 40 USC → 0,04 lot
    const r = calculatePosition(base({ instrument: BTCc, accountCurrency: 'USC', balance: 2000, riskPct: 2,
      entry: 60000, stopLoss: 59000, takeProfit: 62500 }));
    expect(r.valuePerPricePerLot).toBe(1);
    expect(r.lots).toBe(0.04);
    expect(r.units).toBe(0.0004);
    expect(r.grossGainAtTP).toBeCloseTo(100, 9);
    expect(r.rrGross).toBe(2.5);
  });
  it('volume sous le minimum → 0,01 lot et avertissement, risque réel affiché', () => {
    // 1000 USC, 1 % = 10 USC ; SL 20 $ → 2000 USC/lot → 0,005 lot < 0,01 ; à 0,01 lot risque 20 USC = 2 %
    const r = calculatePosition(base({ instrument: XAUc, accountCurrency: 'USC', riskPct: 1, stopLoss: 2630, maxRiskPct: 1 }));
    expect(r.lots).toBe(0.01);
    expect(r.actualRiskPct).toBeCloseTo(2, 9);
    expect(codes(r)).toContain('BELOW_MIN_LOT');
    expect(codes(r)).toContain('RISK_ABOVE_LIMIT');
  });
  it('marge : XAUUSDc 0,02 lot à 2650, levier 1:200 → 26,5 USC', () => {
    const r = calculatePosition(base({ instrument: XAUc, accountCurrency: 'USC', leverage: 200 }));
    expect(r.notional).toBeCloseTo(5300, 9); // 0,02 oz × 2650 = 53 $ = 5300 USC
    expect(r.marginEstimate).toBeCloseTo(26.5, 9);
  });
});

describe('calculateur — BUY / SELL et validation', () => {
  it('SELL valide', () => {
    const r = calculatePosition(base({ side: 'SELL', stopLoss: 2660, takeProfit: 2620 }));
    expect(r.ok).toBe(true);
    expect(r.lots).toBe(0.02);
    expect(r.rrGross).toBe(3);
  });
  it('SL du mauvais côté', () => {
    expect(codes(calculatePosition(base({ side: 'SELL' })))).toContain('SL_WRONG_SIDE');
    expect(codes(calculatePosition(base({ stopLoss: 2660 })))).toContain('SL_WRONG_SIDE');
  });
  it('TP du mauvais côté', () => {
    expect(codes(calculatePosition(base({ takeProfit: 2600 })))).toContain('TP_WRONG_SIDE');
  });
  it('SL = entrée, valeurs négatives', () => {
    expect(codes(calculatePosition(base({ stopLoss: 2650 })))).toContain('SL_EQUALS_ENTRY');
    expect(calculatePosition(base({ balance: -5 })).ok).toBe(false);
    expect(calculatePosition(base({ riskPct: 0 })).ok).toBe(false);
    expect(calculatePosition(base({ entry: Number.NaN })).ok).toBe(false);
  });
  it('R:R défavorable signalé', () => {
    expect(codes(calculatePosition(base({ takeProfit: 2655 })))).toContain('RR_UNFAVORABLE');
  });
  it('inversion BUY ↔ SELL en miroir', () => {
    expect(mirrorSide({ side: 'BUY', entry: 2650, stopLoss: 2640, takeProfit: 2680 }, 3))
      .toEqual({ side: 'SELL', entry: 2650, stopLoss: 2660, takeProfit: 2620 });
  });
  it('déterminisme : deux appels identiques donnent le même résultat', () => {
    expect(calculatePosition(base({ spread: 0.3 }))).toEqual(calculatePosition(base({ spread: 0.3 })));
  });
});

describe('calculateur — forex et conversions', () => {
  it('EURUSDc compte USD standard équivalent : 20 pips', () => {
    // Compte Cent en USC : 1000 USC, 1 % = 10 USC ; 1 lot cent = 1000 EUR → 0,0020 × 1000 = 2 $ = 200 USC/lot → 0,05 lot
    const r = calculatePosition(base({ instrument: EURc, accountCurrency: 'USC', riskPct: 1,
      entry: 1.1, stopLoss: 1.098, takeProfit: 1.104 }));
    expect(r.slPips).toBe(20);
    expect(r.lots).toBe(0.05);
  });
  it('USDJPYc : profit en JPY converti avec USDJPY', () => {
    // 1 lot cent = 1000 USD ; 0,30 × 1000 = 300 JPY = 2 $ = 200 USC/lot ; 1000 USC × 1 % = 10 → 0,05 lot
    const r = calculatePosition(base({ instrument: JPYc, accountCurrency: 'USC', riskPct: 1,
      entry: 150, stopLoss: 149.7, takeProfit: 150.6, rates: [{ pair: 'USDJPY', value: 150, source: 't' }] }));
    expect(r.slPips).toBe(30);
    expect(r.lossPerLot).toBeCloseTo(200, 9);
    expect(r.lots).toBe(0.05);
  });
  it('USDJPYc sans taux → volume non calculé', () => {
    const r = calculatePosition(base({ instrument: JPYc, accountCurrency: 'USC', entry: 150, stopLoss: 149.7, takeProfit: 150.6 }));
    expect(r.ok).toBe(false);
    expect(r.lots).toBeNull();
    expect(codes(r)).toContain('MISSING_RATE');
  });
  it('compte en XOF', () => {
    // 655 957 XOF = 1000 EUR ; 1 % = 6559,57 XOF ; perte/lot = 10 × 100 $ = 1000 $ = 909,09 € = 596 324,5 XOF → 0,011 → 0,01
    const r = calculatePosition(base({ accountCurrency: 'XOF', balance: 655957, riskPct: 1,
      rates: [{ pair: 'EURUSD', value: 1.1, source: 't' }] }));
    expect(r.lossPerLot).toBeCloseTo(596324.545, 2);
    expect(r.lots).toBe(0.01);
  });
  it('commission incluse : 7 $/lot aller-retour', () => {
    // perte/lot = 1000 + 7 = 1007 → 20/1007 = 0,01986 → 0,01
    const r = calculatePosition(base({ commissionPerLot: 7 }));
    expect(r.lossPerLot).toBe(1007);
    expect(r.lots).toBe(0.01);
  });
});

describe('gestion du risque', () => {
  it('break-even BUY / SELL', () => {
    // commission 7 $/lot × 0,1 lot = 0,70 $ ; 1 $ de mouvement à 0,1 lot = 10 $ → 0,07 $ ; BE = 2650 + 0,20 + 0,07
    expect(breakEvenPrice('BUY', 2650, 0.1, 100, 0.2, 7)).toBeCloseTo(2650.27, 9);
    expect(breakEvenPrice('SELL', 2650, 0.1, 100, 0.2, 7)).toBeCloseTo(2649.73, 9);
  });
  it('5 pertes consécutives à 2 % composé : 1000 × 0,98^5', () => {
    const s = losingStreak(1000, 2, 5);
    expect(s).toHaveLength(6);
    expect(s[5]).toBeCloseTo(903.9207968, 6);
    expect(losingStreak(1000, 2, 5, false)[5]).toBeCloseTo(900, 9);
  });
  it('gain nécessaire après drawdown', () => {
    expect(recoveryNeededPct(50)).toBeCloseTo(100, 9);
    expect(recoveryNeededPct(20)).toBeCloseTo(25, 9);
  });
  it('limites : bloque au-delà, avertit à 80 %', () => {
    const limits = { maxRiskPerTradePct: 2, maxDailyLossPct: 5, maxWeeklyLossPct: 10, maxOpenPositions: 3, maxTotalOpenRiskPct: 6 };
    const c = checkLimits(limits, { balance: 1000, dailyPnl: -45, weeklyPnl: -20, openRisks: [20, 20] }, 30);
    const by = Object.fromEntries(c.map((x) => [x.code, x.level]));
    expect(by.TRADE_RISK).toBe('blocked'); // 3 % > 2 %
    expect(by.DAILY_LOSS).toBe('warning'); // 4,5 % ≥ 80 % de 5 %
    expect(by.WEEKLY_LOSS).toBe('ok');
    expect(by.OPEN_POSITIONS).toBe('warning'); // 3 / 3 : limite atteinte (bloqué seulement au-delà)
    expect(by.TOTAL_RISK).toBe('blocked'); // (20 + 20 + 30) / 1000 = 7 % > 6 %
  });
});
