/** Page Price Alerts : création, alertes actives (distance en direct), historique, alertes de session, arrière-plan. */
import { describeAlert, distancePct, type PriceAlert } from '@core/alerts';
import type { SessionRule } from '@core/sessionAlerts';
import { DEFAULT_MARKETS } from '@core/sessions';
import { useState } from 'react';
import { useContextMenu } from '../components/overlays';
import { cx, Flag, Icon, IconButton, Panel } from '../components/ui';
import { useAlerts } from '../data/alerts';
import { useStore } from '../data/store';
import { DASH, fmtDay, fmtPct, fmtPrice, fmtTime } from '../lib/format';
import { playSound } from '../lib/sounds';
import { AlertEditor, emptyAlert } from './alerts/AlertEditor';
import { PageHeader } from './PageHeader';

export function Alerts() {
  const { symbol } = useStore();
  const { alerts, events } = useAlerts();
  const [draft, setDraft] = useState<Partial<PriceAlert>>(() => emptyAlert(symbol));
  const active = alerts.filter((a) => a.active).length;
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(340px,380px)_minmax(0,1fr)_minmax(280px,320px)] gap-3 p-4">
      <div className="flex min-h-0 flex-col gap-3">
        <PageHeader icon="notifications_active" title="Price Alerts" subtitle={`${active} active${active > 1 ? 's' : ''} · surveillées même fenêtre réduite`} />
        <Panel title={draft.createdAt ? 'Modifier l’alerte' : 'Nouvelle alerte'} icon="add_alert" bodyClass="overflow-auto p-3" className="min-h-0 flex-1">
          <AlertEditor draft={draft} onDone={draft.createdAt ? () => setDraft(emptyAlert(symbol)) : undefined} />
        </Panel>
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <AlertList onEdit={(a) => setDraft(a)} />
        <History events={events} />
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <SessionRules />
        <CustomSounds />
        <Background />
      </div>
    </div>
  );
}

function AlertList({ onEdit }: { onEdit: (a: PriceAlert) => void }) {
  const { alerts, setActive, remove, soundList } = useAlerts();
  const { quotes, symbols, openChart } = useStore();
  const menu = useContextMenu();
  const sorted = [...alerts].sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt - a.createdAt);
  return (
    <Panel title={`Alertes (${alerts.length})`} icon="list_alt" className="min-h-0 flex-[3]" bodyClass="overflow-auto">
      {alerts.length === 0 && (
        <div className="grid h-full place-items-center p-6 text-center text-[12px] text-fg-dim">
          <div><Icon name="notifications_off" size={36} /><p className="mt-2">Aucune alerte. Créez-en une à gauche, ou par clic droit sur un graphique (« alerte à ce prix »), ou avec F3.</p></div>
        </div>
      )}
      <table className="w-full text-[12px]">
        <tbody>
          {sorted.map((a) => {
            const info = symbols.find((s) => s.symbol === a.symbol);
            const d = info?.digits ?? 2;
            const q = quotes[a.symbol];
            const dist = q ? distancePct(a, q.last) : null;
            const expired = a.expiresAt !== null && a.expiresAt <= Date.now();
            return (
              <tr key={a.id} className={cx('border-b border-ink-700/40 hover:bg-ink-850', !a.active && 'opacity-55')}
                onContextMenu={(e) => menu(e, [
                  { label: 'Modifier', icon: 'edit', onClick: () => onEdit(a) },
                  { label: a.active ? 'Désactiver' : 'Réactiver', icon: a.active ? 'pause' : 'play_arrow', onClick: () => void setActive(a.id, !a.active) },
                  { label: 'Ouvrir le graphique', icon: 'candlestick_chart', onClick: () => openChart(a.symbol) },
                  { label: 'Supprimer', icon: 'delete', danger: true, onClick: () => void remove(a.id) },
                ])}>
                <td className="w-8 pl-3">
                  <span className={cx('block h-2 w-2 rounded-full', a.active ? 'bg-up animate-pulse-dot text-up' : 'bg-ink-500')} />
                </td>
                <td className="py-2 pr-2">
                  <div className="font-medium">{describeAlert(a, (n) => fmtPrice(n, d))}</div>
                  <div className="text-[11px] text-fg-dim">
                    {a.repeat === 'repeat' ? `répétée (toutes les ${a.cooldownMin} min)` : 'une fois'}
                    {' · '}{a.expiresAt ? `${expired ? 'expirée' : 'expire'} le ${fmtDay(a.expiresAt)} ${fmtTime(a.expiresAt)}` : 'sans expiration'}
                    {' · '}{soundList.find((s) => s.id === a.sound)?.label ?? 'son supprimé (carillon)'}
                    {a.triggerCount > 0 && ` · déclenchée ${a.triggerCount} fois, dernière à ${fmtTime(a.lastTriggeredAt)}`}
                    {a.note && ` · ${a.note}`}
                  </div>
                </td>
                <td className="num w-28 text-right">
                  <div>{fmtPrice(q?.last, d)}</div>
                  <div className={cx('text-[11px]', dist !== null && Math.abs(dist) < 0.3 ? 'text-warn' : 'text-fg-dim')}>
                    {dist === null ? DASH : dist === 0 ? 'dans la zone' : `à ${fmtPct(dist)}`}
                  </div>
                </td>
                <td className="w-24 whitespace-nowrap pr-2 text-right">
                  <IconButton icon={a.active ? 'pause' : 'play_arrow'} title={a.active ? 'Désactiver' : 'Réactiver'} onClick={() => void setActive(a.id, !a.active)} />
                  <IconButton icon="edit" title="Modifier" onClick={() => onEdit(a)} />
                  <IconButton icon="delete" title="Supprimer" onClick={() => void remove(a.id)} className="hover:!text-down" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}

function History({ events }: { events: ReturnType<typeof useAlerts>['events'] }) {
  const { clearEvents } = useAlerts();
  return (
    <Panel title="Historique des alertes" icon="history" className="min-h-0 flex-[2]" bodyClass="overflow-auto"
      actions={events.length > 0 && <IconButton icon="delete_sweep" title="Vider l’historique" onClick={() => void clearEvents()} />}>
      {events.length === 0 && <p className="p-6 text-center text-[12px] text-fg-dim">Aucun déclenchement enregistré.</p>}
      <ul className="divide-y divide-ink-700/40">
        {events.map((e) => (
          <li key={e.id} className="px-3 py-2 text-[12px]">
            <div className="flex items-baseline gap-2">
              <span className="font-medium">{e.symbol}</span>
              <span className="flex-1 truncate">{e.message}</span>
              <span className="num shrink-0 text-[11px] text-fg-muted">{fmtDay(e.time)} {fmtTime(e.time, undefined, true)}</span>
            </div>
            <div className="mt-0.5 flex gap-3 text-[11px] text-fg-dim">
              {!String(e.kind).startsWith('session') && <span className="num">déclencheur {e.target} · observé <span className="text-fg">{e.observed}</span></span>}
              {e.source && <span className="truncate">{e.source}{e.nature ? ` · ${e.nature}` : ''}</span>}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function SessionRules() {
  const { rules, saveRule } = useAlerts();
  const [adding, setAdding] = useState('');
  const sorted = [...rules].sort((a, b) => a.marketId.localeCompare(b.marketId) || a.event.localeCompare(b.event));
  const add = (marketId: string) => {
    if (!marketId) return;
    void saveRule({ id: `${marketId}-open-${Date.now()}`, marketId, event: 'open', minutesBefore: [60, 30, 15, 5], sound: 'carillon', enabled: true });
    setAdding('');
  };
  return (
    <Panel title="Alertes de session" icon="schedule" className="min-h-0 flex-1" bodyClass="overflow-auto">
      <ul className="divide-y divide-ink-700/50">
        {sorted.map((r) => <RuleRow key={r.id} r={r} onSave={(x) => void saveRule(x)} />)}
      </ul>
      <div className="flex items-center gap-2 p-2">
        <select value={adding} onChange={(e) => add(e.target.value)} className="h-8 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none">
          <option value="">+ Ajouter un marché…</option>
          {DEFAULT_MARKETS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
    </Panel>
  );
}

function RuleRow({ r, onSave }: { r: SessionRule; onSave: (r: SessionRule) => void }) {
  const { soundList } = useAlerts();
  const m = DEFAULT_MARKETS.find((x) => x.id === r.marketId);
  const [text, setText] = useState(r.minutesBefore.join(', '));
  const commit = () => {
    const mins = text.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 1440);
    if (mins.length) onSave({ ...r, minutesBefore: mins }); else setText(r.minutesBefore.join(', '));
  };
  return (
    <li className={cx('px-3 py-2', !r.enabled && 'opacity-60')}>
      <div className="flex items-center gap-2">
        {m && <Flag code={m.flag} />}
        <span className="flex-1 truncate text-[12px] font-medium">{m?.name ?? r.marketId}</span>
        <button onClick={() => onSave({ ...r, event: r.event === 'open' ? 'close' : 'open' })}
          className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider', r.event === 'open' ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}
          title="Cliquer pour basculer ouverture / fermeture">{r.event === 'open' ? 'OUVERTURE' : 'FERMETURE'}</button>
        <label className="relative inline-flex cursor-pointer items-center" title={r.enabled ? 'Désactiver' : 'Activer'}>
          <input type="checkbox" checked={r.enabled} onChange={(e) => onSave({ ...r, enabled: e.target.checked })} className="peer sr-only" />
          <span className="h-4 w-7 rounded-full bg-ink-600 transition-colors peer-checked:bg-accent" />
          <span className="absolute left-0.5 h-3 w-3 rounded-full bg-fg transition-transform peer-checked:translate-x-3" />
        </label>
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-fg-dim">
        <span>min avant</span>
        <input value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()}
          className="num h-6 min-w-0 flex-1 rounded border border-ink-600 bg-ink-850 px-1.5 text-fg outline-none focus:border-accent" />
        <select value={r.sound} onChange={(e) => onSave({ ...r, sound: e.target.value })} className="h-6 rounded border border-ink-600 bg-ink-850 px-1 text-[11px] text-fg outline-none">
          {soundList.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <button title="Écouter" onClick={() => void playSound(r.sound)} className="text-fg-dim hover:text-fg"><Icon name="play_arrow" size={16} /></button>
      </div>
    </li>
  );
}

export function CustomSounds() {
  const { soundList, importSound, removeSound } = useAlerts();
  const mine = soundList.filter((s) => s.custom);
  return (
    <Panel title="Mes sons" icon="library_music" bodyClass="p-2"
      actions={<IconButton icon="upload_file" title="Importer un son (MP3, WAV, OGG, M4A, AAC, FLAC — 3 Mo max)" onClick={() => void importSound()} />}>
      {mine.length === 0 ? (
        <button onClick={() => void importSound()} className="flex w-full items-center gap-2 rounded-md border border-dashed border-ink-600 p-2.5 text-left text-[12px] text-fg-muted hover:border-accent hover:text-fg">
          <Icon name="upload_file" size={18} className="text-accent" />
          <span>Importer un son depuis l’ordinateur<span className="block text-[11px] text-fg-dim">MP3, WAV, OGG, M4A, AAC ou FLAC · 3 Mo max · lu 8 s au plus</span></span>
        </button>
      ) : (
        <ul>
          {mine.map((s) => (
            <li key={s.id} className="flex h-8 items-center gap-2 rounded px-1.5 text-[12px] hover:bg-ink-850">
              <Icon name="music_note" size={16} className="text-accent" />
              <span className="flex-1 truncate">{s.label.replace(/^★ /, '')}</span>
              <IconButton icon="play_arrow" title="Écouter" onClick={() => void playSound(s.id)} />
              <IconButton icon="delete" title="Supprimer ce son (les alertes qui l’utilisent joueront le carillon)" onClick={() => void removeSound(s.id)} className="hover:!text-down" />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Background() {
  const { settings, setSettings, alerts } = useAlerts();
  const [note, setNote] = useState<string | null>(null);
  if (!settings) return null;
  const toggle = async (k: 'closeToTray' | 'startWithWindows', v: boolean) => setNote(await setSettings({ ...settings, [k]: v }));
  return (
    <Panel title="Fonctionnement en arrière-plan" icon="desktop_windows" bodyClass="p-3 text-[12px]">
      <label className="flex items-start gap-2 py-1">
        <input type="checkbox" checked={settings.closeToTray} onChange={(e) => void toggle('closeToTray', e.target.checked)} className="mt-0.5 accent-[var(--color-accent)]" />
        <span>Fermer la fenêtre = réduire dans la barre système<span className="block text-[11px] text-fg-dim">Les {alerts.filter((a) => a.active).length} alertes actives continuent tant que l’application tourne et que le flux de prix est disponible.</span></span>
      </label>
      <label className="flex items-start gap-2 py-1">
        <input type="checkbox" checked={settings.startWithWindows} onChange={(e) => void toggle('startWithWindows', e.target.checked)} className="mt-0.5 accent-[var(--color-accent)]" />
        <span>Démarrer avec Windows (fenêtre cachée, alertes actives)</span>
      </label>
      {note && <p className="mt-1 text-[11px] text-warn">{note}</p>}
      <p className="mt-2 text-[11px] text-fg-dim">Pour arrêter complètement : clic droit sur l’icône TRADE DESK de la barre système → Quitter.</p>
    </Panel>
  );
}
