/** Watchlists multiples : ajout / retrait, épinglage, regroupement par catégorie, variations jour et 7 jours. */
import type { Category } from '@core/feed';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { client } from '../../data/client';
import { useStore } from '../../data/store';
import { usePersistent } from '../../lib/storage';
import { fmtPct, toneOf } from '../../lib/format';
import { useContextMenu, useToast } from '../../components/overlays';
import { useAlerts } from '../../data/alerts';
import { cx, Icon, IconButton, Panel } from '../../components/ui';
import { LivePrice } from '../../layout/TopBar';

interface WatchList { id: string; name: string; symbols: string[]; pinned: string[] }
interface WLState { active: string; lists: WatchList[] }
const DEFAULT_WL: WLState = {
  active: 'main',
  lists: [
    { id: 'main', name: 'Principale', symbols: ['XAUUSD', 'BTCUSD', 'ETHUSD', 'XAGUSD', 'EURUSD', 'NAS100'], pinned: ['XAUUSD', 'BTCUSD'] },
    { id: 'indices', name: 'Indices', symbols: ['NAS100', 'SPX500', 'US30', 'DE40'], pinned: [] },
  ],
};

const weekCache = new Map<string, Promise<number | null>>();
/** Variation sur 7 jours à partir de l'historique journalier du flux. */
function weekChange(symbol: string, source: string) {
  const k = `${symbol}|${source}`;
  if (!weekCache.has(k)) {
    weekCache.set(k, client.history(symbol, '1d', 8).then((c) => (c.length >= 8 ? c[0].close : null)).catch(() => null));
  }
  return weekCache.get(k)!;
}

function WeekCell({ symbol, last }: { symbol: string; last?: number }) {
  const { symbols } = useStore();
  const source = symbols.find((x) => x.symbol === symbol)?.source ?? '';
  const [ref, setRef] = useState<number | null>(null);
  useEffect(() => { setRef(null); if (source) void weekChange(symbol, source).then(setRef); }, [symbol, source]);
  const pct = ref && last ? ((last - ref) / ref) * 100 : null;
  return <span className={cx('num', toneOf(pct))}>{fmtPct(pct)}</span>;
}

export function Watchlist() {
  const { quotes, symbols, openChart, setSymbol, setPage } = useStore();
  const [wl, setWl] = usePersistent<WLState>('watchlists', DEFAULT_WL);
  const [grouped, setGrouped] = usePersistent('watchlist-grouped', false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const menu = useContextMenu();
  const { openEditor } = useAlerts();
  const toast = useToast();
  const list = wl.lists.find((l) => l.id === wl.active) ?? wl.lists[0];

  const update = (f: (l: WatchList) => WatchList) =>
    setWl((s) => ({ ...s, lists: s.lists.map((l) => (l.id === list.id ? f(l) : l)) }));
  const togglePin = (s: string) => update((l) => ({ ...l, pinned: l.pinned.includes(s) ? l.pinned.filter((x) => x !== s) : [...l.pinned, s] }));
  const remove = (s: string) => { update((l) => ({ ...l, symbols: l.symbols.filter((x) => x !== s), pinned: l.pinned.filter((x) => x !== s) })); toast({ tone: 'info', title: `${s} retiré de « ${list.name} »` }); };
  const add = (s: string) => { update((l) => ({ ...l, symbols: [...l.symbols, s] })); setAdding(false); };
  const newList = () => {
    const id = `wl-${Date.now()}`;
    setWl((s) => ({ active: id, lists: [...s.lists, { id, name: `Liste ${s.lists.length + 1}`, symbols: [], pinned: [] }] }));
  };

  const rows = useMemo(() => {
    const ordered = [...list.pinned.filter((s) => list.symbols.includes(s)), ...list.symbols.filter((s) => !list.pinned.includes(s))];
    if (!grouped) return [{ cat: null as Category | null, items: ordered }];
    const cats = new Map<Category, string[]>();
    for (const s of ordered) {
      const c = symbols.find((x) => x.symbol === s)?.category ?? 'Actions';
      cats.set(c, [...(cats.get(c) ?? []), s]);
    }
    return [...cats].map(([cat, items]) => ({ cat, items }));
  }, [list, grouped, symbols]);

  return (
    <Panel title="Watchlist" icon="visibility" className="h-full"
      actions={<>
        <IconButton icon="category" title="Regrouper par catégorie" active={grouped} onClick={() => setGrouped(!grouped)} />
        <IconButton icon="add" title="Ajouter un actif" onClick={() => setAdding(!adding)} active={adding} />
      </>}>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-ink-700/60 px-2 py-1.5">
        {wl.lists.map((l) => renaming === l.id ? (
          <input key={l.id} autoFocus defaultValue={l.name} className="h-6 w-24 rounded border border-accent bg-ink-850 px-1.5 text-[11px] outline-none"
            onBlur={(e) => { const n = e.target.value.trim(); if (n) setWl((s) => ({ ...s, lists: s.lists.map((x) => x.id === l.id ? { ...x, name: n } : x) })); setRenaming(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }} />
        ) : (
          <button key={l.id} onClick={() => setWl((s) => ({ ...s, active: l.id }))} onDoubleClick={() => setRenaming(l.id)}
            className={cx('h-6 shrink-0 rounded px-2 text-[11px]', l.id === list.id ? 'bg-ink-700 text-fg' : 'text-fg-dim hover:text-fg')}>{l.name}</button>
        ))}
        <IconButton icon="playlist_add" title="Nouvelle liste" onClick={newList} />
      </div>
      {adding && (
        <div className="flex flex-wrap gap-1 border-b border-ink-700/60 p-2">
          {symbols.filter((s) => !list.symbols.includes(s.symbol)).map((s) => (
            <button key={s.symbol} onClick={() => add(s.symbol)} className="h-6 rounded border border-ink-600 px-2 text-[11px] text-fg-muted hover:border-accent hover:text-fg">
              + {s.symbol}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-auto">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim">
            <tr className="[&_th]:h-7 [&_th]:px-2 [&_th]:font-medium"><th className="text-left">Actif</th><th className="text-right">Prix</th><th className="text-right">Jour</th><th className="text-right">7 j</th></tr>
          </thead>
          <tbody>
            {rows.map((g) => (<Fragment key={g.cat ?? 'all'}>
              {g.cat && <tr><td colSpan={4} className="bg-ink-850/60 px-2 py-1 text-[10px] uppercase tracking-wider text-fg-dim">{g.cat}</td></tr>}
              {g.items.map((s) => {
                const q = quotes[s];
                const d = symbols.find((x) => x.symbol === s)?.digits ?? 2;
                const pinned = list.pinned.includes(s);
                return (
                  <tr key={s} className="group cursor-pointer border-b border-ink-700/40 hover:bg-ink-850" onClick={() => setSymbol(s)} onDoubleClick={() => openChart(s)}
                    onContextMenu={(e) => menu(e, [
                      { label: 'Ouvrir le graphique', icon: 'candlestick_chart', onClick: () => openChart(s) },
                      { label: 'Calculer une position', icon: 'calculate', onClick: () => { setSymbol(s); setPage('calculator'); } },
                      { label: 'Créer une alerte', icon: 'add_alert', onClick: () => openEditor({ symbol: s, kind: 'touch', level: q ? Number(q.last.toFixed(d)) : undefined }) },
                      { label: pinned ? 'Désépingler' : 'Épingler', icon: 'push_pin', onClick: () => togglePin(s) },
                      { label: 'Retirer de la liste', icon: 'delete', danger: true, onClick: () => remove(s) },
                    ])}>
                    <td className="h-9 px-2">
                      <span className="flex items-center gap-1.5">
                        <button onClick={(e) => { e.stopPropagation(); togglePin(s); }} title={pinned ? 'Désépingler' : 'Épingler'}
                          className={cx(pinned ? 'text-warn' : 'text-transparent group-hover:text-fg-dim')}>
                          <Icon name="push_pin" size={14} fill={pinned} />
                        </button>
                        <span className="font-medium">{s}</span>
                      </span>
                    </td>
                    <td className="text-right"><LivePrice value={q?.last} digits={d} /></td>
                    <td className={cx('num px-2 text-right', toneOf(q?.changePct))}>{fmtPct(q?.changePct)}</td>
                    <td className="px-2 text-right"><WeekCell symbol={s} last={q?.last} /></td>
                  </tr>
                );
              })}
            </Fragment>))}
          </tbody>
        </table>
        {list.symbols.length === 0 && <p className="p-6 text-center text-[12px] text-fg-dim">Liste vide — cliquez sur + pour ajouter des actifs.</p>}
      </div>
      <p className="border-t border-ink-700/50 px-2 py-1.5 text-[10px] text-fg-dim">Clic : sélectionner · double-clic : graphique · clic droit : menu · double-clic sur un onglet : renommer</p>
    </Panel>
  );
}
