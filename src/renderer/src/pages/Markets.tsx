/** Tous les marchés : prix, ouverture, plus haut / bas, variations, volume, heure du dernier prix, source et nature. */
import type { Category, Quote } from '@core/feed';
import { useMemo, useState } from 'react';
import { Freshness } from '../components/Freshness';
import { useContextMenu } from '../components/overlays';
import { cx, Icon, NatureBadge, Segmented } from '../components/ui';
import { useStore } from '../data/store';
import { LivePrice } from '../layout/TopBar';
import { DASH, fmtNum, fmtPct, fmtPrice, fmtSigned, fmtTime, toneOf } from '../lib/format';
import { PageHeader } from './PageHeader';

type SortKey = 'symbol' | 'changePct' | 'last' | 'range';
const CATS: ('Tous' | Category)[] = ['Tous', 'Métaux', 'Crypto', 'Forex', 'Indices', 'Matières premières'];

export function Markets() {
  const { symbols, quotes, openChart, setSymbol, setPage, symbol: selected } = useStore();
  const [cat, setCat] = useState<'Tous' | Category>('Tous');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'symbol', dir: 1 });
  const menu = useContextMenu();

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const val = (s: string, qu?: Quote): number | string => {
      if (sort.k === 'symbol') return s;
      if (!qu) return -Infinity;
      if (sort.k === 'changePct') return qu.changePct;
      if (sort.k === 'last') return qu.last;
      return (qu.high - qu.low) / qu.last;
    };
    return symbols
      .filter((s) => (cat === 'Tous' || s.category === cat) && (!t || s.symbol.toLowerCase().includes(t) || s.name.toLowerCase().includes(t)))
      .sort((a, b) => {
        const va = val(a.symbol, quotes[a.symbol]), vb = val(b.symbol, quotes[b.symbol]);
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
      });
  }, [symbols, quotes, cat, q, sort]);

  const Th = ({ k, children, className }: { k?: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={cx('h-8 px-3 font-medium', className)}>
      {k ? (
        <button className="inline-flex items-center gap-0.5 hover:text-fg" onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : -1 }))}>
          {children}{sort.k === k && <Icon name={sort.dir === 1 ? 'arrow_upward' : 'arrow_downward'} size={13} />}
        </button>
      ) : children}
    </th>
  );

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <PageHeader icon="query_stats" title="Markets"
        subtitle="Chaque prix indique sa source et sa nature. Les données différées ne sont jamais présentées comme du temps réel." />
      <div className="flex items-center gap-3">
        <Segmented value={cat} onChange={setCat} options={CATS.map((c) => ({ value: c, label: c }))} />
        <label className="ml-auto flex h-8 w-[280px] items-center gap-2 rounded-md border border-ink-600 bg-ink-850 px-2.5 focus-within:border-accent">
          <Icon name="search" size={17} className="text-fg-dim" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom ou symbole…" className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-dim" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-ink-700/80 bg-ink-900">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 z-10 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim shadow-[0_1px_0_#212a3b]">
            <tr className="text-right">
              <Th k="symbol" className="text-left">Actif</Th>
              <Th k="last">Prix</Th>
              <Th>Ouverture</Th><Th>Haut</Th><Th>Bas</Th>
              <Th>Variation</Th><Th k="changePct">Var. %</Th><Th k="range">Amplitude</Th>
              <Th>Volume</Th><Th>Dernier prix</Th><Th className="text-left">Source</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const qu = quotes[s.symbol];
              const d = s.digits;
              return (
                <tr key={s.symbol} onClick={() => setSymbol(s.symbol)} onDoubleClick={() => s.available && openChart(s.symbol)}
                  onContextMenu={(e) => menu(e, [
                    { label: 'Ouvrir le graphique', icon: 'candlestick_chart', onClick: () => openChart(s.symbol) },
                    { label: 'Calculer une position', icon: 'calculate', onClick: () => { setSymbol(s.symbol); setPage('calculator'); } },
                  ])}
                  className={cx('cursor-pointer border-b border-ink-700/40 text-right hover:bg-ink-850', selected === s.symbol && 'bg-ink-850', !s.available && 'opacity-50')}>
                  <td className="h-11 px-3 text-left">
                    <div className="font-medium">{s.symbol}</div>
                    <div className="text-[10px] text-fg-dim">{s.name} · {s.category}</div>
                  </td>
                  <td className="px-3"><LivePrice value={qu?.last} digits={d} className="text-[13px]" /></td>
                  <td className="num px-3 text-fg-muted">{fmtPrice(qu?.open, d)}</td>
                  <td className="num px-3 text-fg-muted">{fmtPrice(qu?.high, d)}</td>
                  <td className="num px-3 text-fg-muted">{fmtPrice(qu?.low, d)}</td>
                  <td className={cx('num px-3', toneOf(qu?.change))}>{fmtSigned(qu?.change, d)}</td>
                  <td className="px-3"><span className={cx('num inline-block min-w-[66px] rounded px-1.5 py-0.5', toneOf(qu?.changePct), qu && (qu.changePct >= 0 ? 'bg-up-soft' : 'bg-down-soft'))}>{fmtPct(qu?.changePct)}</span></td>
                  <td className="num px-3 text-fg-muted">{qu ? `${fmtNum(((qu.high - qu.low) / qu.last) * 100, 2)} %` : DASH}</td>
                  <td className="num px-3 text-fg-muted" title={s.source?.startsWith('MT5') ? 'Volume en nombre de ticks (MT5)' : undefined}>{qu?.volume != null ? fmtNum(qu.volume, 0) : DASH}</td>
                  <td className="whitespace-nowrap px-3">
                    <div className="num">{qu ? fmtTime(qu.time, undefined, true) : DASH}</div>
                    <Freshness q={qu} />
                  </td>
                  <td className="max-w-[260px] px-3 text-left">
                    <div className="flex items-center gap-1.5">
                      {s.nature && <NatureBadge nature={s.nature} />}
                      <span className="truncate text-[11px] text-fg-muted" title={s.source ?? undefined}>{s.source ?? 'aucune source disponible'}</span>
                    </div>
                    {s.note && <div className="truncate text-[10px] text-fg-dim" title={s.note}>{s.note}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-fg-dim">
        Sources gratuites : MetaTrader 5 (votre terminal, prix du courtier), Binance (bourse crypto, temps réel), Yahoo Finance (différé, usage personnel).
        Variation : depuis la clôture précédente ; Binance : sur 24 h glissantes.
      </p>
    </div>
  );
}
