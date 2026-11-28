/** Barre d'état : mode (réel / démo), état et qualité de chaque source, fraîcheur du flux. */
import { feedQuality } from '@core/backoff';
import { useStore } from '../data/store';
import { fmtTime } from '../lib/format';
import { useNow } from '../lib/useNow';
import { cx, Icon } from '../components/ui';

/** Intervalle normal entre deux messages (MT5 : battement de 10 s quand les prix ne bougent pas). */
const EXPECTED: Record<string, number> = { mt5: 10000, binance: 1000, yahoo: 20000 };
const STATE_COLOR: Record<string, string> = {
  'connecté': 'bg-up', 'connexion': 'bg-accent', 'reconnexion': 'bg-warn', 'déconnecté': 'bg-ink-500', 'indisponible': 'bg-down',
};

export function fmtAge(ms: number | null): string {
  if (ms === null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} j`;
}

export function StatusBar() {
  const { status, lastUpdate, mode, version, setMode } = useStore();
  const now = useNow();
  const demo = status?.mode === 'démo';
  return (
    <footer className={cx('flex h-7 shrink-0 items-center gap-3 border-t px-3 text-[11px]',
      demo ? 'border-[#a855f744] bg-[#a855f70f] text-fg-muted' : 'border-ink-700/70 bg-ink-950 text-fg-muted')}>
      {mode === 'electron' && (
        <div className="flex rounded border border-ink-600 p-px" role="tablist" title="Source des prix">
          {(['réel', 'démo'] as const).map((m) => (
            <button key={m} onClick={() => void setMode(m)}
              className={cx('rounded-sm px-1.5 text-[10px] font-medium uppercase tracking-wider',
                status?.mode === m ? (m === 'démo' ? 'bg-[#a855f744] text-[#c084fc]' : 'bg-up-soft text-up') : 'text-fg-dim hover:text-fg')}>
              {m === 'réel' ? 'Données réelles' : 'Démo'}
            </button>
          ))}
        </div>
      )}
      {demo ? (
        <span className="text-[#c084fc]">Mode démonstration : les prix affichés sont générés, ce ne sont pas des cours réels.</span>
      ) : (
        status?.providers.map((p) => {
          const age = p.lastMessageAt ? now - p.lastMessageAt : null;
          const q = p.state === 'connecté' && age !== null ? feedQuality(age, EXPECTED[p.id] ?? 5000) : null;
          return (
            <span key={p.id} className="flex items-center gap-1.5"
              title={`${p.label} — ${p.state} · ${p.detail}${p.error ? `\nDernière erreur : ${p.error}` : ''}${p.reconnects ? `\nReconnexions : ${p.reconnects}` : ''}${age !== null ? `\nDernier message il y a ${fmtAge(age)}` : ''}`}>
              <span className={cx('h-2 w-2 rounded-full', STATE_COLOR[p.state] ?? 'bg-ink-500', p.state === 'connexion' && 'animate-pulse')} />
              <span className="text-fg">{p.label.split(' (')[0]}</span>
              <span className={cx(p.state === 'connecté' ? 'text-fg-dim' : 'text-warn')}>
                {p.state === 'connecté' ? (q === 'interrompue' ? 'flux muet' : q === 'ralentie' ? 'ralenti' : age === null ? 'prêt' : 'OK') : p.state}
              </span>
            </span>
          );
        })
      )}
      {mode === 'navigateur' && <span className="text-[#c084fc]">Aperçu navigateur : flux démo local uniquement.</span>}
      <span className="ml-auto flex items-center gap-1"><Icon name="update" size={13} className="text-fg-dim" />
        Reçu : <span className="num text-fg">{lastUpdate ? fmtTime(lastUpdate, undefined, true) : '—'}</span></span>
      <span className="text-fg-dim">v{version}</span>
      <span className="text-fg-dim">Aucun ordre n'est envoyé au courtier</span>
    </footer>
  );
}
