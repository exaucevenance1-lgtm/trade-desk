/**
 * Journal de trading : statistiques et graphiques calculés uniquement à partir des trades enregistrés.
 * Aucun chiffre n'est affiché tant qu'il n'y a pas de données.
 */
import { closed, computeStats, dayKey, equityCurve, groupBy, monthKey, rMultiple, statsCsv, tradesCsv, type Trade } from '@core/journal';
import { useMemo, useState, type ReactNode } from 'react';
import { Modal, useContextMenu, useToast } from '../components/overlays';
import { Button, cx, Icon, IconButton, Panel, Segmented } from '../components/ui';
import { client } from '../data/client';
import { useProfile } from '../data/store';
import { useTrades } from '../data/workspace';
import { DASH, fmtDay, fmtMoney, fmtNum, fmtPct, fmtPrice, fmtSigned, fmtTime, toneOf, userTimeZone } from '../lib/format';
import { usePersistent } from '../lib/storage';
import { emptyTrade, TradeEditor } from './journal/TradeEditor';
import { PageHeader } from './PageHeader';

type Tab = 'stats' | 'historique';

export function Journal() {
  const { trades } = useTrades();
  const [profile] = useProfile();
  const ccy = profile.currency;
  const [tab, setTab] = usePersistent<Tab>('journal-tab', 'stats');
  const [startCapital, setStartCapital] = usePersistent<number | null>('journal-start-capital', null);
  const [editing, setEditing] = useState<Trade | null>(null);
  const toast = useToast();
  const stats = useMemo(() => computeStats(trades, startCapital, userTimeZone), [trades, startCapital]);
  const strategies = useMemo(() => [...new Set(trades.map((t) => t.strategy).filter(Boolean))].sort(), [trades]);

  const exportCsv = async (kind: 'trades' | 'stats') => {
    const content = kind === 'trades' ? tradesCsv(trades) : statsCsv(stats, ccy);
    const p = await client.files.saveCsv(`tradedesk-${kind === 'trades' ? 'journal' : 'statistiques'}-${new Date().toISOString().slice(0, 10)}.csv`, content);
    if (p) toast({ tone: 'success', title: 'Export CSV terminé', body: p });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <PageHeader icon="menu_book" title="Trading Journal"
        subtitle={`${trades.length} trade${trades.length > 1 ? 's' : ''} enregistré${trades.length > 1 ? 's' : ''} · statistiques calculées uniquement sur les trades clôturés`}
        right={<div className="flex items-center gap-2">
          <Segmented value={tab} onChange={setTab} options={[{ value: 'stats', label: 'Statistiques' }, { value: 'historique', label: 'Historique' }]} />
          <Button size="sm" icon="download" onClick={() => void exportCsv('trades')} disabled={!trades.length}>CSV trades</Button>
          <Button size="sm" icon="download" onClick={() => void exportCsv('stats')} disabled={!stats.total}>CSV stats</Button>
          <Button size="sm" variant="primary" icon="add" onClick={() => setEditing(emptyTrade(ccy))}>Nouveau trade</Button>
        </div>} />
      <StatStrip s={stats} ccy={ccy} />
      {trades.length === 0 ? (
        <div className="grid flex-1 place-items-center rounded-lg border border-dashed border-ink-600 text-center">
          <div>
            <Icon name="menu_book" size={44} className="text-fg-dim" />
            <p className="mt-2 text-[14px] text-fg-muted">Journal vide : aucune statistique ne peut être calculée.</p>
            <p className="mt-1 text-[12px] text-fg-dim">Ajoutez un trade, ou clôturez une position suivie (page Positions) pour l’inscrire automatiquement.</p>
            <Button className="mt-3" variant="primary" icon="add" onClick={() => setEditing(emptyTrade(ccy))}>Ajouter mon premier trade</Button>
          </div>
        </div>
      ) : tab === 'stats' ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <Panel title="Évolution du capital" icon="show_chart" bodyClass="p-3 flex flex-col"
            actions={<label className="flex items-center gap-1 text-[11px] text-fg-dim">capital de départ
              <input type="number" value={startCapital ?? ''} onChange={(e) => setStartCapital(e.target.value === '' ? null : Number(e.target.value))} placeholder="0"
                className="num h-6 w-24 rounded border border-ink-600 bg-ink-850 px-1.5 text-right text-fg outline-none" /> {ccy}</label>}>
            <EquityChart trades={trades} start={startCapital ?? 0} ccy={ccy} />
          </Panel>
          <Panel title="Calendrier des performances" icon="calendar_month" bodyClass="overflow-auto p-3"><PerfCalendar trades={trades} ccy={ccy} /></Panel>
          <div className="grid min-h-0 grid-cols-2 gap-3">
            <Panel title="Répartition des résultats" icon="bar_chart" bodyClass="p-3"><Distribution trades={trades} ccy={ccy} /></Panel>
            <Panel title="Résultat mensuel" icon="date_range" bodyClass="overflow-auto"><Monthly trades={trades} ccy={ccy} /></Panel>
          </div>
          <div className="grid min-h-0 grid-cols-2 gap-3">
            <Panel title="Par actif" icon="donut_small" bodyClass="overflow-auto p-3"><Bars data={groupBy(trades, (t) => t.symbol)} ccy={ccy} /></Panel>
            <Panel title="Par stratégie" icon="psychology" bodyClass="overflow-auto p-3"><Bars data={groupBy(trades, (t) => t.strategy || 'Sans stratégie')} ccy={ccy} /></Panel>
          </div>
        </div>
      ) : (
        <History trades={trades} ccy={ccy} strategies={strategies} onEdit={setEditing} />
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing && trades.some((t) => t.id === editing.id) ? 'Modifier le trade' : 'Nouveau trade'} icon="edit_note" width={760}>
        {editing && <TradeEditor initial={editing} strategies={strategies} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

function StatStrip({ s, ccy }: { s: ReturnType<typeof computeStats>; ccy: string }) {
  const cell = (label: string, value: ReactNode, tone?: string, sub?: ReactNode) => (
    <div className="min-w-0 px-3 py-2">
      <div className="truncate text-[10px] font-medium uppercase tracking-wider text-fg-dim">{label}</div>
      <div className={cx('num mt-0.5 truncate text-[15px] font-medium', tone)}>{value}</div>
      {sub && <div className="truncate text-[10px] text-fg-dim">{sub}</div>}
    </div>
  );
  return (
    <div className="grid shrink-0 grid-cols-11 divide-x divide-ink-700/60 rounded-lg border border-ink-700/80 bg-ink-900">
      {cell('Trades', s.total, '', `${s.breakeven} à l’équilibre`)}
      {cell('Gagnants', s.wins, 'text-up')}
      {cell('Perdants', s.losses, 'text-down')}
      {cell('Win rate', s.winRate === null ? DASH : fmtPct(s.winRate, 1, false))}
      {cell('Profit factor', s.profitFactor === null ? (s.total ? 'non défini' : DASH) : fmtNum(s.profitFactor, 2), s.profitFactor !== null ? (s.profitFactor >= 1 ? 'text-up' : 'text-down') : '', s.profitFactor === null && s.total ? 'aucune perte' : undefined)}
      {cell('Gain moyen', s.avgWin === null ? DASH : fmtNum(s.avgWin), 'text-up', ccy)}
      {cell('Perte moyenne', s.avgLoss === null ? DASH : fmtSigned(-s.avgLoss), 'text-down', ccy)}
      {cell('Résultat net', s.total ? fmtSigned(s.net) : DASH, toneOf(s.net), s.avgR !== null ? `${ccy} · R moyen ${fmtSigned(s.avgR, 2)}` : ccy)}
      {cell('Drawdown max', s.total ? fmtNum(s.maxDrawdown) : DASH, 'text-down', s.maxDrawdownPct !== null && s.total ? `${ccy} · ${fmtPct(s.maxDrawdownPct, 1, false)}` : `${ccy} · capital de départ ?`)}
      {cell('Meilleure journée', s.bestDay ? fmtSigned(s.bestDay.result) : DASH, 'text-up', s.bestDay?.day)}
      {cell('Pire journée', s.worstDay ? fmtSigned(s.worstDay.result) : DASH, 'text-down', s.worstDay?.day)}
    </div>
  );
}

/** Courbe de capital en SVG (un point par trade clôturé). */
function EquityChart({ trades, start, ccy }: { trades: Trade[]; start: number; ccy: string }) {
  const pts = equityCurve(trades, start);
  const [hover, setHover] = useState<number | null>(null);
  if (pts.length < 2) return <p className="m-auto text-[12px] text-fg-dim">Au moins un trade clôturé est nécessaire.</p>;
  const W = 800, H = 220, P = 6;
  const ys = pts.map((p) => p.equity);
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const x = (i: number) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - min) / span) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.equity).toFixed(1)}`).join('');
  const up = ys[ys.length - 1] >= ys[0];
  const color = up ? 'var(--color-up)' : 'var(--color-down)';
  const h = hover !== null ? pts[hover] : pts[pts.length - 1];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline gap-3 text-[12px]">
        <span className="num text-[18px] font-medium">{fmtMoney(h.equity, ccy)}</span>
        <span className={cx('num', toneOf(h.equity - start))}>{fmtSigned(h.equity - start)} depuis le départ</span>
        <span className="ml-auto text-fg-dim">{hover !== null && hover > 0 ? `trade n° ${hover} · ${fmtDay(h.time)} ${fmtTime(h.time)}` : `${pts.length - 1} trades`}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 min-h-0 w-full flex-1"
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))); }}
        onMouseLeave={() => setHover(null)}>
        <defs><linearGradient id="eq" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.25" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        {start >= min && start <= max && <line x1={P} x2={W - P} y1={y(start)} y2={y(start)} stroke="#3d4a61" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <path d={`${d}L${x(pts.length - 1)},${H}L${x(0)},${H}Z`} fill="url(#eq)" />
        <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#5d687e" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** Calendrier mensuel des résultats journaliers. */
function PerfCalendar({ trades, ccy }: { trades: Trade[]; ccy: string }) {
  const last = closed(trades).at(-1);
  const [month, setMonth] = useState(() => monthKey(last?.closedAt ?? Date.now(), userTimeZone));
  const days = groupBy(trades, (t) => dayKey(t.closedAt!, userTimeZone));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1), nDays = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const maxAbs = Math.max(1, ...[...days].filter(([k]) => k.startsWith(month)).map(([, v]) => Math.abs(v)));
  const shift = (k: number) => { const d = new Date(y, m - 1 + k, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  const total = [...days].filter(([k]) => k.startsWith(month)).reduce((a, [, v]) => a + v, 0);
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <IconButton icon="chevron_left" title="Mois précédent" onClick={() => shift(-1)} />
        <span className="w-36 text-center text-[13px] font-medium capitalize">{first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</span>
        <IconButton icon="chevron_right" title="Mois suivant" onClick={() => shift(1)} />
        <span className={cx('num ml-auto text-[12px]', toneOf(total))}>{fmtSigned(total)} {ccy}</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-fg-dim">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: offset }, (_, i) => <span key={`o${i}`} />)}
        {Array.from({ length: nDays }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, '0')}`;
          const v = days.get(key);
          const a = v === undefined ? 0 : 0.15 + 0.6 * (Math.abs(v) / maxAbs);
          return (
            <div key={key} title={v === undefined ? 'aucun trade' : `${key} : ${fmtSigned(v)} ${ccy}`}
              className="flex h-9 flex-col justify-between rounded border border-ink-700/60 px-1 py-0.5 text-left"
              style={{ background: v === undefined ? undefined : v >= 0 ? `rgba(46,189,133,${a})` : `rgba(246,70,93,${a})` }}>
              <span className="text-[9px] text-fg-muted">{i + 1}</span>
              {v !== undefined && <span className="num truncate text-[10px] font-medium">{fmtSigned(v, 0)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Distribution({ trades, ccy }: { trades: Trade[]; ccy: string }) {
  const r = closed(trades).map((t) => t.result!);
  if (!r.length) return <p className="text-[12px] text-fg-dim">{DASH}</p>;
  const min = Math.min(...r, 0), max = Math.max(...r, 0);
  const n = Math.min(12, Math.max(4, Math.ceil(Math.sqrt(r.length)) + 2));
  const w = (max - min) / n || 1;
  const bins = Array.from({ length: n }, (_, i) => ({ from: min + i * w, to: min + (i + 1) * w, c: 0 }));
  for (const v of r) bins[Math.min(n - 1, Math.floor((v - min) / w))].c++;
  const top = Math.max(...bins.map((b) => b.c));
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-40 items-end gap-1">
        {bins.map((b, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end" title={`${fmtNum(b.from, 0)} à ${fmtNum(b.to, 0)} ${ccy} : ${b.c} trade(s)`}>
            <span className="text-[9px] text-fg-dim">{b.c || ''}</span>
            <div className={cx('w-full rounded-t', b.to <= 0 ? 'bg-down/70' : b.from >= 0 ? 'bg-up/70' : 'bg-ink-500')} style={{ height: `${(b.c / top) * 100}%`, minHeight: b.c ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <div className="num mt-1 flex justify-between text-[9px] text-fg-dim"><span>{fmtNum(min, 0)}</span><span>0</span><span>{fmtNum(max, 0)} {ccy}</span></div>
    </div>
  );
}

function Monthly({ trades, ccy }: { trades: Trade[]; ccy: string }) {
  const m = [...groupBy(trades, (t) => monthKey(t.closedAt!, userTimeZone))].sort((a, b) => b[0].localeCompare(a[0]));
  return (
    <table className="w-full text-[12px]">
      <tbody>
        {m.map(([k, v]) => {
          const n = closed(trades).filter((t) => monthKey(t.closedAt!, userTimeZone) === k).length;
          return (
            <tr key={k} className="border-b border-ink-700/40">
              <td className="px-3 py-1.5 capitalize">{new Date(`${k}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</td>
              <td className="text-right text-fg-dim">{n} trade{n > 1 ? 's' : ''}</td>
              <td className={cx('num px-3 text-right', toneOf(v))}>{fmtSigned(v)} {ccy}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Bars({ data, ccy }: { data: Map<string, number>; ccy: string }) {
  const rows = [...data].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, v]) => Math.abs(v)));
  if (!rows.length) return <p className="text-[12px] text-fg-dim">{DASH}</p>;
  return (
    <div className="space-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="text-[12px]">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate" title={k}>{k}</span>
            <span className={cx('num shrink-0', toneOf(v))}>{fmtSigned(v)} {ccy}</span>
          </div>
          <div className="mt-1 flex h-2 overflow-hidden rounded bg-ink-800">
            <div className="flex flex-1 justify-end border-r border-ink-500">{v < 0 && <div className="h-full rounded-l bg-down/70" style={{ width: `${(Math.abs(v) / max) * 100}%` }} />}</div>
            <div className="flex flex-1">{v > 0 && <div className="h-full rounded-r bg-up/70" style={{ width: `${(v / max) * 100}%` }} />}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function History({ trades, ccy, strategies, onEdit }: { trades: Trade[]; ccy: string; strategies: string[]; onEdit: (t: Trade) => void }) {
  const [f, setF] = useState({ symbol: '', strategy: '', side: '', outcome: '', q: '', from: '', to: '' });
  const menu = useContextMenu();
  const toast = useToast();
  const symbols = [...new Set(trades.map((t) => t.symbol))].sort();
  const rows = trades.filter((t) =>
    (!f.symbol || t.symbol === f.symbol) && (!f.strategy || t.strategy === f.strategy) && (!f.side || t.side === f.side)
    && (!f.outcome || (f.outcome === 'ouvert' ? t.result === null : f.outcome === 'gagnant' ? (t.result ?? 0) > 0 : f.outcome === 'perdant' ? (t.result ?? 0) < 0 : t.result === 0))
    && (!f.q || `${t.comment} ${t.strategy} ${t.symbol}`.toLowerCase().includes(f.q.toLowerCase()))
    && (!f.from || (t.closedAt ?? t.openedAt) >= new Date(f.from).getTime()) && (!f.to || (t.closedAt ?? t.openedAt) <= new Date(f.to).getTime() + 86400e3));
  const sel = 'h-8 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none';
  const del = async (t: Trade) => { await client.journal.remove(t.id); toast({ tone: 'info', title: 'Trade supprimé', body: `${t.side} ${t.symbol}` }); };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select className={sel} value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })}><option value="">Tous les actifs</option>{symbols.map((s) => <option key={s}>{s}</option>)}</select>
        <select className={sel} value={f.strategy} onChange={(e) => setF({ ...f, strategy: e.target.value })}><option value="">Toutes stratégies</option>{strategies.map((s) => <option key={s}>{s}</option>)}</select>
        <select className={sel} value={f.side} onChange={(e) => setF({ ...f, side: e.target.value })}><option value="">BUY et SELL</option><option>BUY</option><option>SELL</option></select>
        <select className={sel} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>
          <option value="">Tous résultats</option><option value="gagnant">Gagnants</option><option value="perdant">Perdants</option><option value="équilibre">À l’équilibre</option><option value="ouvert">Encore ouverts</option>
        </select>
        <input type="date" className={cx(sel, '[color-scheme:dark]')} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} title="Du" />
        <input type="date" className={cx(sel, '[color-scheme:dark]')} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} title="Au" />
        <input className={cx(sel, 'w-48')} placeholder="Rechercher un commentaire…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <span className="ml-auto text-[11px] text-fg-dim">{rows.length} / {trades.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-ink-700/80 bg-ink-900">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 z-10 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim shadow-[0_1px_0_#212a3b]">
            <tr className="[&_th]:h-8 [&_th]:px-3 [&_th]:font-medium [&_th]:text-right">
              <th className="!text-left">Clôture</th><th className="!text-left">Actif</th><th>Entrée</th><th>SL</th><th>TP</th><th>Sortie</th><th>Volume</th><th>Résultat</th><th>R</th><th className="!text-left">Stratégie / commentaire</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const r = rMultiple(t);
              const d = t.entry >= 100 ? 2 : 5;
              return (
                <tr key={t.id} onDoubleClick={() => onEdit(t)} className="border-b border-ink-700/40 text-right hover:bg-ink-850"
                  onContextMenu={(e) => menu(e, [{ label: 'Modifier', icon: 'edit', onClick: () => onEdit(t) }, { label: 'Supprimer', icon: 'delete', danger: true, onClick: () => void del(t) }])}>
                  <td className="num px-3 py-2 text-left text-fg-muted">{t.closedAt ? `${fmtDay(t.closedAt)} ${fmtTime(t.closedAt)}` : <span className="text-warn">ouvert</span>}</td>
                  <td className="px-3 text-left"><span className={cx('mr-1.5 rounded px-1 text-[10px] font-bold', t.side === 'BUY' ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}>{t.side}</span><span className="font-medium">{t.symbol}</span></td>
                  <td className="num px-3">{fmtPrice(t.entry, d)}</td>
                  <td className="num px-3 text-fg-muted">{fmtPrice(t.stopLoss, d)}</td>
                  <td className="num px-3 text-fg-muted">{fmtPrice(t.takeProfit, d)}</td>
                  <td className="num px-3">{fmtPrice(t.exit, d)}</td>
                  <td className="num px-3">{fmtNum(t.volume, 2)}</td>
                  <td className={cx('num px-3 font-medium', toneOf(t.result))}>{t.result === null ? DASH : `${fmtSigned(t.result)} ${t.currency || ccy}`}</td>
                  <td className={cx('num px-3', toneOf(r))}>{r === null ? DASH : fmtSigned(r, 2)}</td>
                  <td className="max-w-[320px] px-3 text-left">
                    <div className="truncate">{t.strategy || <span className="text-fg-dim">—</span>}</div>
                    {t.comment && <div className="truncate text-[11px] text-fg-dim" title={t.comment}>{t.comment}</div>}
                    {t.screenshots.length > 0 && <div className="flex items-center gap-1 text-[11px] text-accent"><Icon name="photo_library" size={14} />{t.screenshots.length} capture{t.screenshots.length > 1 ? 's' : ''}</div>}
                  </td>
                  <td className="whitespace-nowrap px-2"><IconButton icon="edit" title="Modifier" onClick={() => onEdit(t)} /><IconButton icon="delete" title="Supprimer" onClick={() => void del(t)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
