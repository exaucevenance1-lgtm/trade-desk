/**
 * Positions préparées ou saisies à la main : suivi du prix, distances au SL / TP, P&L et risque théoriques,
 * alertes d'approche, clôture vers le journal. Aucun ordre n'est jamais envoyé au courtier.
 */
import { BUILTIN_INSTRUMENTS, findInstrument } from '@core/instruments';
import { calculatePosition } from '@core/position';
import { useState } from 'react';
import { Modal, useContextMenu, useToast } from '../components/overlays';
import { Button, cx, Icon, IconButton, NatureBadge, NumberField, Panel } from '../components/ui';
import { client, type TrackedPosition } from '../data/client';
import { positionMetrics } from '../data/positionMetrics';
import { quoteSymbolOf, useProfile, useRiskSettings, useStore } from '../data/store';
import { usePositions, valuePerPoint } from '../data/workspace';
import { DASH, fmtDay, fmtMoney, fmtNum, fmtPct, fmtPrice, fmtSigned, toneOf, uscToUsd } from '../lib/format';
import { load } from '../lib/storage';
import type { CalcState } from './calculator/useCalculator';
import { PageHeader } from './PageHeader';

const err = (e: unknown) => String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function emptyPosition(): TrackedPosition {
  return { id: `pos-${Date.now().toString(36)}`, instrument: 'XAUUSDc', symbol: 'XAUUSD', side: 'BUY', entry: 0, stopLoss: 0, takeProfit: null, volume: 0.01,
    status: 'préparée', createdAt: 0, openedAt: null, note: '', proximityPct: 20, alerted: { sl: false, tp: false, slHit: false, tpHit: false } };
}

export function Positions() {
  const { positions } = usePositions();
  const { quotes } = useStore();
  const [profile] = useProfile();
  const [editing, setEditing] = useState<TrackedPosition | null>(null);
  const [closing, setClosing] = useState<TrackedPosition | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const toast = useToast();
  const menu = useContextMenu();
  const ccy = profile.currency;

  const live = positions.filter((p) => p.status !== 'clôturée');
  const list = showClosed ? positions : live;
  const totals = live.filter((p) => p.status === 'ouverte').reduce((acc, p) => {
    const m = positionMetrics(p, quotes[p.symbol], valuePerPoint(p.instrument, profile));
    return { risk: acc.risk + Math.max(0, m.initialRisk ?? 0), pnl: acc.pnl + (m.pnl ?? 0), giveBack: acc.giveBack + (m.giveBack ?? 0) };
  }, { risk: 0, pnl: 0, giveBack: 0 });

  /** Reprend les saisies du calculateur (volume recalculé avec le même moteur). */
  const fromCalculator = () => {
    const c = load<CalcState | null>('calc', null);
    const spec = c ? findInstrument(c.instrument) : undefined;
    if (!c || !spec || c.entry === null || c.stopLoss === null || profile.balance === null || c.riskPct === null) {
      toast({ tone: 'warning', title: 'Calculateur incomplet', body: 'Renseignez solde, risque, entrée et Stop Loss dans le calculateur.' });
      return;
    }
    const r = calculatePosition({ instrument: spec, side: c.side, balance: profile.balance, accountCurrency: ccy, riskPct: c.riskPct, entry: c.entry,
      stopLoss: c.stopLoss, takeProfit: c.takeProfit, spread: c.spread ?? 0, commissionPerLot: c.commission ?? 0, includeCostsInRisk: c.includeCosts });
    if (!r.ok || r.lots === null) { toast({ tone: 'warning', title: 'Calcul invalide', body: r.issues.find((i) => i.level === 'error')?.message }); return; }
    setEditing({ ...emptyPosition(), instrument: spec.symbol, symbol: quoteSymbolOf(spec.symbol), side: c.side, entry: c.entry, stopLoss: c.stopLoss,
      takeProfit: c.takeProfit, volume: r.lots });
  };

  const setStatus = async (p: TrackedPosition, status: TrackedPosition['status']) => {
    try { await client.positions.save({ ...p, status, openedAt: status === 'ouverte' ? Date.now() : p.openedAt }); } catch (e) { toast({ tone: 'error', title: 'Erreur', body: err(e) }); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <PageHeader icon="swap_vert" title="Positions"
        subtitle="Positions préparées ou saisies à la main — suivi théorique, aucun ordre n’est envoyé au courtier."
        right={<div className="flex gap-2">
          <Button size="sm" icon="calculate" onClick={fromCalculator}>Depuis le calculateur</Button>
          <Button size="sm" variant="primary" icon="add" onClick={() => setEditing(emptyPosition())}>Nouvelle position</Button>
        </div>} />
      <div className="grid shrink-0 grid-cols-4 divide-x divide-ink-700/60 rounded-lg border border-ink-700/80 bg-ink-900">
        {[
          ['Positions ouvertes', `${live.filter((p) => p.status === 'ouverte').length}`, '', `${live.filter((p) => p.status === 'préparée').length} préparée(s)`],
          ['Risque initial total', fmtMoney(totals.risk, ccy), 'text-down', ccy === 'USC' ? uscToUsd(totals.risk) : profile.balance ? fmtPct((totals.risk / profile.balance) * 100, 2, false) + ' du solde' : ''],
          ['P&L théorique', fmtSigned(totals.pnl) + ' ' + ccy, toneOf(totals.pnl), ccy === 'USC' ? uscToUsd(totals.pnl) : ''],
          ['À rendre jusqu’aux SL', fmtMoney(totals.giveBack, ccy), 'text-warn', 'depuis les prix actuels'],
        ].map(([l, v, t, s]) => (
          <div key={l} className="px-4 py-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-fg-dim">{l}</div>
            <div className={cx('num mt-0.5 text-[17px] font-medium', t)}>{v}</div>
            <div className="text-[11px] text-fg-dim">{s}</div>
          </div>
        ))}
      </div>
      <Panel title={`Suivi (${list.length})`} icon="monitoring" className="min-h-0 flex-1" bodyClass="overflow-auto"
        actions={<label className="flex items-center gap-1.5 text-[11px] text-fg-muted"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />afficher les clôturées</label>}>
        {list.length === 0 && <p className="p-8 text-center text-[12px] text-fg-dim">Aucune position suivie. Créez-en une, ou reprenez le calcul du calculateur.</p>}
        <table className="w-full text-[12px]">
          {list.length > 0 && (
            <thead className="sticky top-0 z-10 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim shadow-[0_1px_0_#212a3b]">
              <tr className="[&_th]:h-8 [&_th]:px-3 [&_th]:font-medium [&_th]:text-right">
                <th className="!text-left">Position</th><th>Entrée</th><th>SL</th><th>TP</th><th>Volume</th><th>Risque initial</th><th>Gain potentiel</th>
                <th>Prix actuel</th><th className="!text-left">Distance au SL</th><th>Jusqu’au TP</th><th>P&L théorique</th><th className="!text-left">État</th><th />
              </tr>
            </thead>
          )}
          <tbody>
            {list.map((p) => {
              const q = quotes[p.symbol];
              const spec = findInstrument(p.instrument);
              const d = spec?.digits ?? 2;
              const vpp = valuePerPoint(p.instrument, profile);
              const m = positionMetrics(p, q, vpp);
              const sl = m.toSlPct;
              const state = p.status === 'clôturée' ? 'clôturée' : p.alerted.slHit ? 'SL touché' : p.alerted.tpHit ? 'TP touché' : p.status;
              return (
                <tr key={p.id} className={cx('border-b border-ink-700/40 text-right hover:bg-ink-850', p.status === 'clôturée' && 'opacity-50')}
                  onContextMenu={(e) => menu(e, [
                    { label: 'Modifier', icon: 'edit', onClick: () => setEditing(p) },
                    ...(p.status === 'préparée' ? [{ label: 'Marquer comme ouverte', icon: 'play_arrow', onClick: () => void setStatus(p, 'ouverte') }] : []),
                    ...(p.status !== 'clôturée' ? [{ label: 'Clôturer → journal', icon: 'task_alt', onClick: () => setClosing(p) }] : []),
                    { label: 'Supprimer', icon: 'delete', danger: true, onClick: () => void client.positions.remove(p.id) },
                  ])}>
                  <td className="px-3 py-2 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className={cx('rounded px-1 text-[10px] font-bold', p.side === 'BUY' ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}>{p.side}</span>
                      <span className="font-medium">{p.instrument}</span>
                    </div>
                    <div className="text-[10px] text-fg-dim">{p.note || (p.openedAt ? `ouverte ${fmtDay(p.openedAt)}` : 'préparée')}</div>
                  </td>
                  <td className="num px-3">{fmtPrice(p.entry, d)}</td>
                  <td className="num px-3 text-down">{fmtPrice(p.stopLoss, d)}</td>
                  <td className="num px-3 text-up">{fmtPrice(p.takeProfit, d)}</td>
                  <td className="num px-3">{fmtNum(p.volume, 2)}</td>
                  <td className="num px-3 text-down" title={vpp === null ? 'Fiche instrument ou taux manquant' : undefined}>{m.initialRisk === null ? DASH : m.initialRisk <= 0 ? 'aucun (SL en gain)' : fmtMoney(m.initialRisk, ccy)}</td>
                  <td className="num px-3 text-up">{m.potentialGain === null ? DASH : fmtMoney(m.potentialGain, ccy)}{m.rr !== null && <div className="text-[10px] text-fg-dim">R:R 1:{fmtNum(m.rr, 2)}</div>}</td>
                  <td className="num px-3">{fmtPrice(m.price, d)}{q && <div className="flex justify-end"><NatureBadge nature={q.nature} /></div>}</td>
                  <td className="w-36 px-3 text-left">
                    {sl === null ? DASH : (
                      <>
                        <div className="h-1.5 overflow-hidden rounded-full bg-ink-700">
                          <div className={cx('h-full', sl < p.proximityPct ? 'bg-down' : sl < 50 ? 'bg-warn' : 'bg-up')} style={{ width: `${Math.max(0, Math.min(100, sl))}%` }} />
                        </div>
                        <div className="num mt-0.5 text-[10px] text-fg-dim">{sl <= 0 ? 'SL franchi' : sl > 100 ? `en gain · SL à ${fmtNum(sl, 0)} % de la distance initiale` : `reste ${fmtNum(sl, 0)} % de la distance`}</div>
                      </>
                    )}
                  </td>
                  <td className="num px-3 text-fg-muted">{m.toTp === null ? DASH : m.toTp <= 0 ? 'atteint' : fmtPrice(m.toTp, d)}</td>
                  <td className={cx('num px-3 font-medium', toneOf(m.pnl))}>{m.pnl === null ? DASH : `${fmtSigned(m.pnl)} ${ccy}`}</td>
                  <td className="px-3 text-left">
                    <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase', state === 'ouverte' ? 'bg-up-soft text-up' : state === 'préparée' ? 'bg-accent-soft text-accent'
                      : state === 'SL touché' ? 'bg-down-soft text-down' : state === 'TP touché' ? 'bg-up-soft text-up' : 'bg-ink-700 text-fg-dim')}>{state}</span>
                  </td>
                  <td className="whitespace-nowrap px-2">
                    {p.status === 'préparée' && <IconButton icon="play_arrow" title="Marquer comme ouverte (suivi + alertes)" onClick={() => void setStatus(p, 'ouverte')} />}
                    {p.status !== 'clôturée' && <IconButton icon="task_alt" title="Clôturer → journal" onClick={() => setClosing(p)} />}
                    <IconButton icon="edit" title="Modifier" onClick={() => setEditing(p)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
      <p className="text-[11px] text-fg-dim">Alertes : notification quand il reste moins du seuil choisi (20 % par défaut) de la distance jusqu’au SL ou au TP, puis quand le niveau est franchi. Le P&L est théorique (prix de la source, hors frais réels).</p>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Position suivie" icon="swap_vert" width={620}>
        {editing && <PositionEditor initial={editing} onDone={() => setEditing(null)} />}
      </Modal>
      <Modal open={closing !== null} onClose={() => setClosing(null)} title="Clôturer la position" icon="task_alt" width={480}>
        {closing && <CloseForm p={closing} onDone={() => setClosing(null)} />}
      </Modal>
    </div>
  );
}

function PositionEditor({ initial, onDone }: { initial: TrackedPosition; onDone: () => void }) {
  const [p, setP] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [risk] = useRiskSettings();
  const [profile] = useProfile();
  const set = <K extends keyof TrackedPosition>(k: K, v: TrackedPosition[K]) => setP((x) => ({ ...x, [k]: v }));
  const m = positionMetrics(p, undefined, valuePerPoint(p.instrument, profile));
  const riskPct = m.initialRisk !== null && profile.balance ? (m.initialRisk / profile.balance) * 100 : null;
  const save = async () => {
    try { await client.positions.save(p); onDone(); } catch (e) { setErrors([err(e)]); }
  };
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Instrument</span>
          <select value={p.instrument} onChange={(e) => setP({ ...p, instrument: e.target.value, symbol: quoteSymbolOf(e.target.value) })}
            className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none focus:border-accent">
            {BUILTIN_INSTRUMENTS.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol} — {i.name}</option>)}
          </select>
        </label>
        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Sens</span>
          <div className="grid h-10 grid-cols-2 gap-1 rounded-md bg-ink-850 p-1">
            {(['BUY', 'SELL'] as const).map((s) => <button key={s} onClick={() => set('side', s)} className={cx('rounded px-3 text-[12px] font-bold', p.side === s ? (s === 'BUY' ? 'bg-up text-ink-950' : 'bg-down text-white') : 'text-fg-muted')}>{s}</button>)}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        <NumberField label="Entrée" value={p.entry || null} onChange={(v) => set('entry', v ?? 0)} />
        <NumberField label="Stop Loss" value={p.stopLoss || null} onChange={(v) => set('stopLoss', v ?? 0)} />
        <NumberField label="Take Profit" value={p.takeProfit} onChange={(v) => set('takeProfit', v)} />
        <NumberField label="Volume" value={p.volume} onChange={(v) => set('volume', v ?? 0)} step={0.01} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">État</span>
          <select value={p.status} onChange={(e) => set('status', e.target.value as TrackedPosition['status'])} className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none">
            <option value="préparée">Préparée (pas encore prise)</option><option value="ouverte">Ouverte (suivie, alertes)</option>
          </select>
        </label>
        <NumberField label="Alerte d’approche" value={p.proximityPct} onChange={(v) => set('proximityPct', v ?? 20)} suffix="%" hint="de la distance restante" />
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Note</span>
          <input value={p.note} maxLength={500} onChange={(e) => set('note', e.target.value)} className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none focus:border-accent" />
        </label>
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-850 p-2.5 text-[12px]">
        Risque si le SL est touché : <b className="num text-down">{m.initialRisk === null ? DASH : fmtMoney(m.initialRisk, profile.currency)}</b>
        {riskPct !== null && <> = <b className={cx('num', riskPct > risk.maxRiskPerTradePct ? 'text-warn' : '')}>{fmtPct(riskPct, 2, false)}</b> du solde (limite {risk.maxRiskPerTradePct} %)</>}
        {m.potentialGain !== null && <> · gain au TP <b className="num text-up">{fmtMoney(m.potentialGain, profile.currency)}</b></>}
      </div>
      {errors.map((e) => <div key={e} className="flex gap-2 rounded-md border border-down/40 bg-down-soft p-2 text-[12px]"><Icon name="error" size={16} className="text-down" />{e}</div>)}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Annuler</Button>
        <Button variant="primary" icon="save" onClick={() => void save()}>Enregistrer</Button>
      </div>
    </div>
  );
}

function CloseForm({ p, onDone }: { p: TrackedPosition; onDone: () => void }) {
  const { quotes } = useStore();
  const [profile] = useProfile();
  const toast = useToast();
  const q = quotes[p.symbol];
  const vpp = valuePerPoint(p.instrument, profile);
  const [exit, setExit] = useState<number | null>(q ? Number(q.last.toFixed(findInstrument(p.instrument)?.digits ?? 2)) : null);
  const computed = exit !== null && vpp !== null ? (exit - p.entry) * (p.side === 'BUY' ? 1 : -1) * vpp * p.volume : null;
  const [result, setResult] = useState<number | null>(null);
  const [strategy, setStrategy] = useState('');
  const [comment, setComment] = useState('');
  const final = result ?? (computed === null ? null : Number(computed.toFixed(2)));
  const submit = async () => {
    if (exit === null || final === null) return;
    try {
      await client.positions.close(p.id, exit, final, profile.currency, strategy, comment);
      toast({ tone: 'success', title: 'Position clôturée', body: `Ajoutée au journal : ${fmtSigned(final)} ${profile.currency}` });
      onDone();
    } catch (e) { toast({ tone: 'error', title: 'Erreur', body: err(e) }); }
  };
  return (
    <div className="flex flex-col gap-3 p-4">
      <NumberField label="Prix de sortie" value={exit} onChange={setExit} hint={q ? `prix actuel ${fmtPrice(q.last, 2)} (${q.nature})` : undefined} />
      <NumberField label={`Résultat net (${profile.currency})`} value={final} onChange={setResult}
        hint={computed !== null ? `calculé depuis les prix (hors frais) : ${fmtSigned(computed)} — remplacez-le par le résultat du relevé MT5 si différent` : 'Saisissez le résultat'} />
      <input value={strategy} onChange={(e) => setStrategy(e.target.value)} placeholder="Stratégie" className="h-9 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none" />
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Commentaire" rows={2} className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-[12px] outline-none" />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Annuler</Button>
        <Button variant="primary" icon="task_alt" disabled={exit === null || final === null} onClick={() => void submit()}>Clôturer et inscrire au journal</Button>
      </div>
    </div>
  );
}
