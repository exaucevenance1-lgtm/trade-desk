/** Recherche globale (Ctrl+K) : actifs par nom ou symbole, et pages. */
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../data/store';
import { fmtPct, fmtPrice, toneOf } from '../lib/format';
import { cx, Icon, Kbd } from '../components/ui';
import { NAV } from './nav';

type Item = { kind: 'symbol' | 'page'; id: string; label: string; sub: string; icon: string; run: () => void };

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { symbols, quotes, openChart, setPage, setSymbol } = useStore();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  useEffect(() => { if (open) { setQ(''); setSel(0); } }, [open]);

  const items = useMemo<Item[]>(() => {
    const t = q.trim().toLowerCase();
    const syms: Item[] = symbols
      .filter((s) => !t || s.symbol.toLowerCase().includes(t) || s.name.toLowerCase().includes(t) || s.category.toLowerCase().includes(t))
      .map((s) => ({ kind: 'symbol', id: s.symbol, label: s.symbol, sub: `${s.name} · ${s.category}`, icon: 'candlestick_chart',
        run: () => openChart(s.symbol) }));
    const pages: Item[] = NAV.filter((n) => !t || n.label.toLowerCase().includes(t))
      .map((n) => ({ kind: 'page', id: n.id, label: n.label, sub: n.shortcut ?? 'Page', icon: n.icon, run: () => setPage(n.id) }));
    return [...syms, ...pages].slice(0, 30);
  }, [q, symbols, openChart, setPage]);

  if (!open) return null;
  const run = (i: Item) => { i.run(); onClose(); };
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] animate-fade-in" onMouseDown={onClose}>
      <div className="mx-auto mt-[12vh] w-[620px] overflow-hidden rounded-xl border border-ink-600 bg-ink-900 shadow-2xl shadow-black/70"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex h-12 items-center gap-3 border-b border-ink-700 px-4">
          <Icon name="search" className="text-fg-dim" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }}
            placeholder="XAUUSD, Bitcoin, Sessions…" className="flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-dim"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              if (e.key === 'Enter' && items[sel]) run(items[sel]);
            }} />
          <Kbd>Échap</Kbd>
        </div>
        <ul className="max-h-[420px] overflow-auto p-1.5">
          {items.length === 0 && <li className="p-6 text-center text-fg-dim">Aucun résultat pour « {q} »</li>}
          {items.map((it, i) => {
            const quote = it.kind === 'symbol' ? quotes[it.id] : undefined;
            const digits = symbols.find((s) => s.symbol === it.id)?.digits ?? 2;
            return (
              <li key={it.kind + it.id}>
                <button onMouseEnter={() => setSel(i)} onClick={() => run(it)}
                  onContextMenu={(e) => { e.preventDefault(); if (it.kind === 'symbol') { setSymbol(it.id); onClose(); } }}
                  className={cx('flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left', i === sel && 'bg-ink-800')}>
                  <Icon name={it.icon} className="text-fg-dim" />
                  <span className="w-24 font-medium">{it.label}</span>
                  <span className="flex-1 truncate text-[12px] text-fg-dim">{it.sub}</span>
                  {quote && <span className="num text-[13px]">{fmtPrice(quote.last, digits)}</span>}
                  {quote && <span className={cx('num w-20 text-right text-[12px]', toneOf(quote.changePct))}>{fmtPct(quote.changePct)}</span>}
                  {it.kind === 'page' && <span className="text-[11px] text-fg-dim">Aller à la page</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
