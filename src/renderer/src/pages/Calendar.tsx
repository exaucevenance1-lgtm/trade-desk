/** Calendrier économique : événements de la semaine, filtres, compte à rebours, rappels avant publication. */
import { CURRENCY_FLAG, filterEvents, type Category, type EconEvent, type EventRule, type Impact } from '@core/calendar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '../components/overlays';
import { Button, cx, Flag, Icon, IconButton, Panel } from '../components/ui';
import { useAlerts } from '../data/alerts';
import { client, type CalendarStatus } from '../data/client';
import { fmtCountdown, fmtDay, fmtTime } from '../lib/format';
import { useNow } from '../lib/useNow';
import { playSound } from '../lib/sounds';
import { PageHeader } from './PageHeader';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNY'];
const IMPACTS: { id: Impact; label: string; bars: number; cls: string }[] = [
  { id: 'élevé', label: 'Élevé', bars: 3, cls: 'bg-down' },
  { id: 'moyen', label: 'Moyen', bars: 2, cls: 'bg-warn' },
  { id: 'faible', label: 'Faible', bars: 1, cls: 'bg-ink-500' },
  { id: 'férié', label: 'Férié', bars: 0, cls: 'bg-accent' },
];
const CATEGORIES: Category[] = ['Banque centrale', 'Taux d’intérêt', 'Inflation', 'Emploi / NFP', 'Chômage', 'PIB', 'PMI', 'Ventes au détail', 'Discours', 'Autre'];
type Range = 'jour' | 'semaine' | 'tout';

function ImpactBars({ impact }: { impact: Impact }) {
  const i = IMPACTS.find((x) => x.id === impact)!;
  if (impact === 'férié') return <span className="rounded bg-accent-soft px-1 text-[9px] font-bold text-accent">FÉRIÉ</span>;
  return (
    <span className="inline-flex items-end gap-[2px]" title={`Impact ${i.label.toLowerCase()}`}>
      {[1, 2, 3].map((b) => <span key={b} className={cx('w-[4px] rounded-sm', b <= i.bars ? i.cls : 'bg-ink-700')} style={{ height: 4 + b * 3 }} />)}
    </span>
  );
}

export function Calendar() {
  const now = useNow();
  const toast = useToast();
  const [events, setEvents] = useState<EconEvent[]>([]);
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [cur, setCur] = useState<string[]>([]);
  const [imp, setImp] = useState<Impact[]>(['élevé', 'moyen']);
  const [cat, setCat] = useState<Category | ''>('');
  const [q, setQ] = useState('');
  const [range, setRange] = useState<Range>('semaine');

  const load = useCallback(async () => {
    const t = Date.now();
    setEvents(await client.calendar.events(t - 30 * 86400e3, t + 14 * 86400e3));
    setStatus(await client.calendar.status());
  }, []);
  useEffect(() => { void load(); return client.calendar.onChanged(() => void load()); }, [load]);

  const shown = useMemo(() => {
    const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
    const from = range === 'jour' ? startToday.getTime() : range === 'semaine' ? startToday.getTime() - 3 * 86400e3 : 0;
    const to = range === 'jour' ? startToday.getTime() + 86400e3 : Infinity;
    return filterEvents(events, { currencies: cur, impacts: imp, categories: cat ? [cat] : [], search: q }).filter((e) => e.time >= from && e.time < to);
  }, [events, cur, imp, cat, q, range, now]);

  const days = useMemo(() => {
    const m = new Map<string, EconEvent[]>();
    for (const e of shown) { const k = new Date(e.time).toDateString(); m.set(k, [...(m.get(k) ?? []), e]); }
    return [...m];
  }, [shown]);
  const next = events.find((e) => e.time > now && e.impact === 'élevé');
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const refresh = async () => {
    const err = await client.calendar.refresh();
    if (err) toast({ tone: 'warning', title: 'Calendrier', body: err }); else toast({ tone: 'success', title: 'Calendrier mis à jour' });
    await load();
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_320px] gap-3 p-4">
      <div className="flex min-h-0 flex-col gap-3">
        <PageHeader icon="event" title="Economic Calendar"
          subtitle={status ? <>Source : {status.source} · {status.lastFetch ? `mis à jour ${fmtDay(status.lastFetch)} ${fmtTime(status.lastFetch)}` : 'jamais téléchargé'} · heures en fuseau local</> : '…'}
          right={<Button size="sm" icon="refresh" className="whitespace-nowrap" onClick={() => void refresh()} title="Respecte la limite de la source (au plus toutes les 15 min)">Mettre à jour</Button>} />
        {status?.error && <div className="flex gap-2 rounded-md border border-warn/30 bg-warn-soft p-2.5 text-[12px]"><Icon name="cloud_off" size={17} className="text-warn" />{status.error}</div>}

        {next && (
          <div className="flex items-center gap-4 rounded-lg border border-down/30 bg-gradient-to-r from-down-soft to-transparent px-4 py-3">
            <Icon name="campaign" className="text-down" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium uppercase tracking-wider text-fg-dim">Prochain événement à fort impact</div>
              <div className="flex items-center gap-2 truncate text-[14px] font-medium"><Flag code={next.flag} />{next.currency} · {next.title}</div>
            </div>
            <div className="text-right">
              <div className="num text-[20px] text-down">{fmtCountdown(next.time - now)}</div>
              <div className="text-[11px] text-fg-dim">{fmtDay(next.time)} {fmtTime(next.time)}</div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-ink-600 bg-ink-850 p-0.5">
            {(['jour', 'semaine', 'tout'] as Range[]).map((r) => (
              <button key={r} onClick={() => setRange(r)} className={cx('h-7 rounded px-2.5 text-[12px] capitalize', range === r ? 'bg-ink-600 text-fg' : 'text-fg-muted')}>
                {r === 'jour' ? 'Aujourd’hui' : r === 'semaine' ? 'Semaine' : 'Tout l’historique'}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {IMPACTS.map((i) => (
              <button key={i.id} onClick={() => setImp(toggle(imp, i.id))}
                className={cx('flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px]', imp.includes(i.id) ? 'border-ink-500 bg-ink-700 text-fg' : 'border-ink-700 text-fg-dim')}>
                <ImpactBars impact={i.id} />{i.label}
              </button>
            ))}
          </div>
          <select value={cat} onChange={(e) => setCat(e.target.value as Category | '')} className="h-7 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none">
            <option value="">Toutes catégories</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="ml-auto flex h-7 w-52 items-center gap-1.5 rounded-md border border-ink-600 bg-ink-850 px-2 focus-within:border-accent">
            <Icon name="search" size={15} className="text-fg-dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="NFP, CPI, Powell…" className="flex-1 bg-transparent text-[12px] outline-none placeholder:text-fg-dim" />
          </label>
        </div>
        <div className="flex flex-wrap gap-1">
          {CURRENCIES.map((c) => (
            <button key={c} onClick={() => setCur(toggle(cur, c))}
              className={cx('flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium', cur.includes(c) ? 'border-accent bg-accent-soft text-fg' : 'border-ink-700 text-fg-muted hover:border-ink-500')}>
              <Flag code={CURRENCY_FLAG[c] ?? 'UN'} />{c}
            </button>
          ))}
          {cur.length > 0 && <button onClick={() => setCur([])} className="px-2 text-[11px] text-fg-dim hover:text-fg">toutes les devises</button>}
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-ink-700/80 bg-ink-900">
          {days.length === 0 && (
            <div className="grid h-full place-items-center p-8 text-center text-[12px] text-fg-dim">
              {events.length === 0 ? 'Aucun événement en mémoire : la source n’a pas encore été téléchargée.' : 'Aucun événement pour ces filtres.'}
            </div>
          )}
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 z-10 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim shadow-[0_1px_0_#212a3b]">
              <tr className="[&_th]:h-8 [&_th]:px-3 [&_th]:font-medium">
                <th className="text-left">Heure</th><th className="text-left">Devise</th><th>Impact</th><th className="text-left">Événement</th>
                <th className="text-right">Réel</th><th className="text-right">Prévision</th><th className="text-right">Précédent</th>
              </tr>
            </thead>
            {days.map(([d, list]) => (
              <tbody key={d}>
                <tr><td colSpan={7} className="bg-ink-850/70 px-3 py-1.5 text-[11px] font-medium capitalize text-fg-muted">{fmtDay(list[0].time)}</td></tr>
                {list.map((e) => {
                  const past = e.time < now;
                  const soon = !past && e.time - now < 3600e3;
                  return (
                    <tr key={e.id} className={cx('border-b border-ink-700/40 hover:bg-ink-850', past && 'opacity-45')}>
                      <td className="num w-24 px-3 py-2">{fmtTime(e.time)}{soon && <div className="text-[10px] text-warn">dans {fmtCountdown(e.time - now).replace(/^00:/, '')}</div>}</td>
                      <td className="w-20 px-3"><span className="flex items-center gap-1.5 font-medium"><Flag code={e.flag} />{e.currency}</span></td>
                      <td className="w-16 text-center"><ImpactBars impact={e.impact} /></td>
                      <td className="px-3">
                        <div className={cx(e.impact === 'élevé' && 'font-medium')}>{e.title}</div>
                        <div className="text-[10px] text-fg-dim">{e.category}</div>
                      </td>
                      <td className="num w-20 px-3 text-right text-fg-dim" title="Valeur publiée non fournie par la source gratuite">{e.actual ?? '—'}</td>
                      <td className="num w-20 px-3 text-right">{e.forecast ?? '—'}</td>
                      <td className="num w-20 px-3 text-right text-fg-muted">{e.previous ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
        <p className="text-[11px] text-fg-dim">{status?.coverage} Usage personnel ; la source limite le nombre de requêtes (mise à jour automatique toutes les heures).</p>
      </div>
      <EventRules />
    </div>
  );
}

function EventRules() {
  const [rules, setRules] = useState<EventRule[]>([]);
  const { soundList } = useAlerts();
  const load = useCallback(async () => setRules(await client.calendar.rules()), []);
  useEffect(() => { void load(); return client.calendar.onChanged(() => void load()); }, [load]);
  const save = async (r: EventRule) => { await client.calendar.saveRule(r); await load(); };
  const add = () => void save({ id: `ev-${Date.now().toString(36)}`, currencies: ['USD'], impacts: ['élevé'], minutesBefore: [30, 5], sound: 'alarme', enabled: true });
  return (
    <Panel title="Alertes d’événements" icon="notifications" bodyClass="overflow-auto" className="min-h-0"
      actions={<IconButton icon="add" title="Nouvelle règle" onClick={add} />}>
      <ul className="divide-y divide-ink-700/50">
        {rules.map((r) => <RuleCard key={r.id} r={r} sounds={soundList} onSave={save} onDelete={async () => { await client.calendar.deleteRule(r.id); await load(); }} />)}
      </ul>
      <p className="p-3 text-[11px] text-fg-dim">Notification Windows + son avant la publication des événements choisis (60, 30, 15, 5 min… personnalisables).</p>
    </Panel>
  );
}

function RuleCard({ r, sounds, onSave, onDelete }: { r: EventRule; sounds: { id: string; label: string }[]; onSave: (r: EventRule) => Promise<void>; onDelete: () => Promise<void> }) {
  const [mins, setMins] = useState(r.minutesBefore.join(', '));
  const t = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  return (
    <li className={cx('space-y-2 p-3', !r.enabled && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <label className="flex flex-1 items-center gap-2 text-[12px] font-medium">
          <input type="checkbox" checked={r.enabled} onChange={(e) => void onSave({ ...r, enabled: e.target.checked })} className="accent-[var(--color-accent)]" />
          {r.enabled ? 'Active' : 'Désactivée'}
        </label>
        <IconButton icon="delete" title="Supprimer" onClick={() => void onDelete()} />
      </div>
      <div className="flex flex-wrap gap-1">
        {CURRENCIES.map((c) => (
          <button key={c} onClick={() => void onSave({ ...r, currencies: t(r.currencies, c) })}
            className={cx('h-6 rounded px-1.5 text-[10px] font-medium', r.currencies.includes(c) ? 'bg-accent-soft text-accent' : 'bg-ink-850 text-fg-dim')}>{c}</button>
        ))}
      </div>
      <div className="flex gap-1">
        {IMPACTS.filter((i) => i.id !== 'férié').map((i) => (
          <button key={i.id} onClick={() => void onSave({ ...r, impacts: t(r.impacts, i.id) })}
            className={cx('flex h-6 items-center gap-1 rounded px-1.5 text-[10px]', r.impacts.includes(i.id) ? 'bg-ink-700 text-fg' : 'bg-ink-850 text-fg-dim')}>
            <ImpactBars impact={i.id} />{i.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-fg-dim">
        <span>min avant</span>
        <input value={mins} onChange={(e) => setMins(e.target.value)}
          onBlur={() => { const m = mins.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 1440); if (m.length) void onSave({ ...r, minutesBefore: m }); else setMins(r.minutesBefore.join(', ')); }}
          className="num h-6 min-w-0 flex-1 rounded border border-ink-600 bg-ink-850 px-1.5 text-fg outline-none focus:border-accent" />
        <select value={r.sound} onChange={(e) => void onSave({ ...r, sound: e.target.value })} className="h-6 max-w-[100px] rounded border border-ink-600 bg-ink-850 px-1 text-fg outline-none">
          {sounds.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <button title="Écouter" onClick={() => void playSound(r.sound)}><Icon name="play_arrow" size={16} /></button>
      </div>
      {r.currencies.length === 0 && <p className="text-[10px] text-warn">Aucune devise : toutes les devises sont suivies.</p>}
    </li>
  );
}
