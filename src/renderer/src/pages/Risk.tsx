/**
 * Risk Manager : limites du plan de trading, état en direct (journal + positions ouvertes),
 * exposition par position, simulateur de pertes consécutives, calcul du break-even.
 */
import { BUILTIN_INSTRUMENTS, findInstrument } from '@core/instruments';
import { closed, dayKey } from '@core/journal';
import { breakEvenPrice, checkLimits, losingStreak, recoveryNeededPct, type LimitCheck } from '@core/risk';
import { useMemo, useState } from 'react';
import { cx, Icon, NumberField, Panel, Segmented } from '../components/ui';
import { positionMetrics } from '../data/positionMetrics';
import { useProfile, useRiskSettings, useStore, type RiskSettings } from '../data/store';
import { usePositions, useTrades, valuePerPoint } from '../data/workspace';
import { DASH, fmtMoney, fmtNum, fmtPct, fmtPrice, uscToUsd, userTimeZone } from '../lib/format';
import { PageHeader } from './PageHeader';

const LABELS: Record<string, { label: string; icon: string; unit: string }> = {
  TRADE_RISK: { label: 'Risque du prochain trade', icon: 'target', unit: '%' },
  DAILY_LOSS: { label: 'Perte du jour', icon: 'today', unit: '%' },
  WEEKLY_LOSS: { label: 'Perte de la semaine', icon: 'date_range', unit: '%' },
  OPEN_POSITIONS: { label: 'Positions ouvertes', icon: 'swap_vert', unit: '' },
  TOTAL_RISK: { label: 'Risque total ouvert', icon: 'shield', unit: '%' },
};

/** Début de semaine (lundi 00:00 local). */
const weekStart = (now: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

export function Risk() {
  const [limits, setLimits] = useRiskSettings();
  const [profile] = useProfile();
  const { trades } = useTrades();
  const { positions } = usePositions();
  const { quotes } = useStore();
  const ccy = profile.currency;
  const [nextRisk, setNextRisk] = useState<number | null>(limits.maxRiskPerTradePct);

  const open = positions.filter((p) => p.status === 'ouverte');
  const exposures = open.map((p) => ({ p, m: positionMetrics(p, quotes[p.symbol], valuePerPoint(p.instrument, profile)) }));
  const now = Date.now();
  const c = closed(trades);
  const today = dayKey(now, userTimeZone);
  const dailyPnl = c.filter((t) => dayKey(t.closedAt!, userTimeZone) === today).reduce((a, t) => a + t.result!, 0);
  const weeklyPnl = c.filter((t) => t.closedAt! >= weekStart(now)).reduce((a, t) => a + t.result!, 0);
  const bal = profile.balance;
  const checks = bal ? checkLimits(limits, { balance: bal, dailyPnl, weeklyPnl, openRisks: exposures.map((e) => Math.max(0, e.m.initialRisk ?? 0)) },
    ((nextRisk ?? 0) / 100) * bal) : null;
  const setL = (k: keyof RiskSettings, v: number | null) => v !== null && v >= 0 && setLimits((l) => ({ ...l, [k]: v }));

  return (
    <div className="grid h-full min-h-0 grid-cols-[320px_minmax(0,1fr)_340px] gap-3 overflow-auto p-4">
      <div className="flex flex-col gap-3">
        <PageHeader icon="shield" title="Risk Manager" subtitle="Votre plan, et où vous en êtes." />
        <Panel title="Limites du plan" icon="rule" bodyClass="grid grid-cols-2 gap-2 p-3">
          <NumberField label="Risque / trade" value={limits.maxRiskPerTradePct} onChange={(v) => setL('maxRiskPerTradePct', v)} suffix="%" step={0.1} />
          <NumberField label="R:R minimal" value={limits.minRR} onChange={(v) => setL('minRR', v)} step={0.1} />
          <NumberField label="Perte max / jour" value={limits.maxDailyLossPct} onChange={(v) => setL('maxDailyLossPct', v)} suffix="%" step={0.5} />
          <NumberField label="Perte max / semaine" value={limits.maxWeeklyLossPct} onChange={(v) => setL('maxWeeklyLossPct', v)} suffix="%" step={0.5} />
          <NumberField label="Positions max" value={limits.maxOpenPositions} onChange={(v) => setL('maxOpenPositions', v === null ? null : Math.round(v))} step={1} />
          <NumberField label="Risque total max" value={limits.maxTotalOpenRiskPct} onChange={(v) => setL('maxTotalOpenRiskPct', v)} suffix="%" step={0.5} />
        </Panel>
        <BreakEven />
      </div>

      <div className="flex min-h-0 flex-col gap-3">
        <Panel title="État par rapport au plan" icon="monitor_heart"
          actions={<label className="flex items-center gap-1 text-[11px] text-fg-dim">prochain trade
            <input type="number" step={0.1} value={nextRisk ?? ''} onChange={(e) => setNextRisk(e.target.value === '' ? null : Number(e.target.value))}
              className="num h-6 w-14 rounded border border-ink-600 bg-ink-850 px-1 text-right text-fg outline-none" /> %</label>}>
          {!checks ? (
            <p className="p-6 text-center text-[12px] text-warn">Renseignez le solde du compte (calculateur ou paramètres) pour comparer votre exposition au plan.</p>
          ) : (
            <div className="grid grid-cols-5 gap-2 p-3">{checks.map((ch) => <Gauge key={ch.code} c={ch} />)}</div>
          )}
          <p className="px-3 pb-3 text-[11px] text-fg-dim">
            Perte du jour et de la semaine : trades clôturés du journal ({fmtMoney(dailyPnl, ccy)} aujourd’hui, {fmtMoney(weeklyPnl, ccy)} cette semaine).
            Risque ouvert : positions marquées « ouvertes » dans la page Positions.
          </p>
        </Panel>
        <Panel title="Capital exposé par position" icon="stacked_bar_chart" className="min-h-[220px] flex-1" bodyClass="overflow-auto p-3">
          {exposures.length === 0 ? <p className="py-6 text-center text-[12px] text-fg-dim">Aucune position ouverte suivie.</p> : (
            <>
              {bal !== null && (
                <div className="mb-3">
                  <div className="flex h-4 overflow-hidden rounded bg-ink-800" title="Part du solde exposée (risque jusqu’aux SL)">
                    {exposures.map(({ p, m }, i) => (
                      <div key={p.id} style={{ width: `${Math.min(100, (Math.max(0, m.initialRisk ?? 0) / bal) * 100 * 10)}%` }}
                        className={cx('h-full border-r border-ink-950', ['bg-down/80', 'bg-warn/80', 'bg-accent/80', 'bg-[#a78bfa]'][i % 4])} />
                    ))}
                  </div>
                  <div className="mt-1 text-[10px] text-fg-dim">Échelle ×10 : la barre pleine = 10 % du solde exposé.</div>
                </div>
              )}
              <table className="w-full text-[12px]">
                <tbody>
                  {exposures.map(({ p, m }) => (
                    <tr key={p.id} className="border-b border-ink-700/40">
                      <td className="py-1.5"><span className={cx('mr-1.5 rounded px-1 text-[10px] font-bold', p.side === 'BUY' ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}>{p.side}</span>{p.instrument} · {fmtNum(p.volume, 2)} lot</td>
                      <td className="num text-right text-down">{m.initialRisk === null ? DASH : fmtMoney(Math.max(0, m.initialRisk), ccy)}</td>
                      <td className="num w-20 text-right text-fg-muted">{m.initialRisk !== null && bal ? fmtPct((Math.max(0, m.initialRisk) / bal) * 100, 2, false) : DASH}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Panel>
      </div>

      <StreakSimulator defaultBalance={bal} ccy={ccy} defaultRisk={limits.maxRiskPerTradePct} />
    </div>
  );
}

function Gauge({ c }: { c: LimitCheck }) {
  const l = LABELS[c.code];
  const pct = c.limit > 0 ? Math.min(100, (c.value / c.limit) * 100) : 0;
  const color = c.level === 'blocked' ? 'text-down' : c.level === 'warning' ? 'text-warn' : 'text-up';
  const bar = c.level === 'blocked' ? 'bg-down' : c.level === 'warning' ? 'bg-warn' : 'bg-up';
  return (
    <div className={cx('rounded-lg border p-2.5', c.level === 'blocked' ? 'border-down/50 bg-down-soft' : c.level === 'warning' ? 'border-warn/40 bg-warn-soft' : 'border-ink-700 bg-ink-850')}>
      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-fg-dim"><Icon name={l.icon} size={14} />{l.label}</div>
      <div className={cx('num mt-1 text-[18px] font-medium', color)}>{Number.isFinite(c.value) ? fmtNum(c.value, l.unit ? 2 : 0) : DASH}{l.unit && <span className="text-[12px]"> {l.unit}</span>}</div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-700"><div className={cx('h-full', bar)} style={{ width: `${pct}%` }} /></div>
      <div className="mt-1 text-[10px] text-fg-dim">limite {c.limit}{l.unit && ` ${l.unit}`} · {c.level === 'blocked' ? 'DÉPASSÉE' : c.level === 'warning' ? 'proche' : 'respectée'}</div>
    </div>
  );
}

function StreakSimulator({ defaultBalance, ccy, defaultRisk }: { defaultBalance: number | null; ccy: string; defaultRisk: number }) {
  const [balance, setBalance] = useState<number | null>(defaultBalance);
  const [risk, setRisk] = useState<number | null>(defaultRisk);
  const [n, setN] = useState<number | null>(10);
  const [mode, setMode] = useState<'compose' | 'fixe'>('compose');
  const series = useMemo(() => (balance && risk && n ? losingStreak(balance, risk, Math.min(50, Math.round(n)), mode === 'compose') : []), [balance, risk, n, mode]);
  const last = series.at(-1);
  const dd = balance && last !== undefined ? ((balance - last) / balance) * 100 : null;
  const max = series[0] ?? 1;
  return (
    <Panel title="Simulateur de pertes consécutives" icon="trending_down" bodyClass="flex flex-col gap-3 p-3">
      <div className="grid grid-cols-3 gap-2">
        <NumberField label="Capital" value={balance} onChange={setBalance} suffix={ccy} />
        <NumberField label="Risque" value={risk} onChange={setRisk} suffix="%" step={0.1} />
        <NumberField label="Pertes" value={n} onChange={setN} step={1} />
      </div>
      <Segmented value={mode} onChange={setMode} size="sm" options={[
        { value: 'compose', label: 'Risque recalculé sur le capital restant' }, { value: 'fixe', label: 'Montant fixe' }]} />
      {series.length > 1 && (
        <>
          <div className="flex h-28 items-end gap-[2px]">
            {series.map((v, i) => <div key={i} title={`après ${i} perte(s) : ${fmtMoney(v, ccy)}`} className={cx('flex-1 rounded-t', i === 0 ? 'bg-accent/70' : 'bg-down/60')} style={{ height: `${(v / max) * 100}%` }} />)}
          </div>
          <div className="rounded-md border border-ink-700 bg-ink-850 p-2.5 text-[12px] leading-relaxed">
            Après <b>{series.length - 1}</b> pertes : <b className="num">{fmtMoney(last, ccy)}</b>{ccy === 'USC' && <span className="text-fg-dim"> ({uscToUsd(last)})</span>}<br />
            Baisse du capital : <b className="num text-down">{fmtPct(dd, 1, false)}</b><br />
            Gain nécessaire pour revenir au départ : <b className="num text-warn">{dd === null ? DASH : fmtPct(recoveryNeededPct(dd), 1, false)}</b>
          </div>
          <table className="w-full text-[11px]">
            <tbody>
              {[1, 3, 5, 10, 20].filter((k) => k < series.length).map((k) => (
                <tr key={k} className="border-b border-ink-700/40">
                  <td className="py-1 text-fg-muted">{k} perte{k > 1 ? 's' : ''}</td>
                  <td className="num text-right">{fmtMoney(series[k], ccy)}</td>
                  <td className="num w-16 text-right text-down">−{fmtPct(((series[0] - series[k]) / series[0]) * 100, 1, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="text-[11px] text-fg-dim">Une série de pertes est normale même avec une stratégie gagnante : le risque par trade décide de ce qu’il reste après.</p>
    </Panel>
  );
}

function BreakEven() {
  const [profile] = useProfile();
  const { quotes } = useStore();
  const [instrument, setInstrument] = useState('XAUUSDc');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [entry, setEntry] = useState<number | null>(null);
  const [lots, setLots] = useState<number | null>(0.01);
  const [spread, setSpread] = useState<number | null>(null);
  const [commission, setCommission] = useState<number | null>(null);
  const spec = findInstrument(instrument);
  const vpp = valuePerPoint(instrument, profile);
  const be = entry && lots && vpp ? breakEvenPrice(side, entry, lots, vpp, spread ?? 0, commission ?? 0) : null;
  const q = quotes[instrument.replace(/[cm]$/, '')];
  return (
    <Panel title="Break-even" icon="balance" bodyClass="flex flex-col gap-2 p-3">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <select value={instrument} onChange={(e) => setInstrument(e.target.value)} className="h-9 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none">
          {BUILTIN_INSTRUMENTS.map((i) => <option key={i.symbol}>{i.symbol}</option>)}
        </select>
        <Segmented value={side} onChange={setSide} size="sm" options={[{ value: 'BUY', label: 'BUY' }, { value: 'SELL', label: 'SELL' }]} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Entrée" value={entry} onChange={setEntry}
          action={q && <button className="normal-case tracking-normal text-accent" onClick={() => setEntry(Number(q.last.toFixed(spec?.digits ?? 2)))}>actuel</button>} />
        <NumberField label="Lots" value={lots} onChange={setLots} step={0.01} />
        <NumberField label="Spread" value={spread} onChange={setSpread} suffix="prix" />
        <NumberField label="Commission / lot" value={commission} onChange={setCommission} suffix={profile.currency} />
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-850 p-2.5 text-[12px]">
        Seuil de rentabilité : <b className="num text-[15px]">{be === null ? DASH : fmtPrice(be, spec?.digits ?? 2)}</b>
        {be !== null && entry && <span className="text-fg-dim"> ({side === 'BUY' ? '+' : '−'}{fmtPrice(Math.abs(be - entry), spec?.digits ?? 2)} par rapport à l’entrée)</span>}
      </div>
    </Panel>
  );
}
