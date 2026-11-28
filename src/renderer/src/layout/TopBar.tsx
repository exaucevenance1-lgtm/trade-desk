import { useEffect, useRef, useState } from 'react';
import { useStore } from '../data/store';
import { fmtPct, fmtPrice, fmtSigned, fmtTime, toneOf, userTimeZone } from '../lib/format';
import { Button, cx, Icon, Kbd, NatureBadge } from '../components/ui';
import { Freshness } from '../components/Freshness';
import { useAlerts } from '../data/alerts';

/** Prix qui clignote vert / rouge à chaque changement. */
export function LivePrice({ value, digits, className }: { value: number | undefined; digits: number; className?: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState('');
  useEffect(() => {
    if (value !== undefined && prev.current !== undefined && value !== prev.current) {
      setFlash(value > prev.current ? 'flash-up' : 'flash-down');
      const t = setTimeout(() => setFlash(''), 700);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
  }, [value]);
  return <span className={cx('num rounded px-0.5', flash, className)}>{fmtPrice(value, digits)}</span>;
}

function Clock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="flex items-center gap-3 whitespace-nowrap text-[12px] text-fg-muted">
      <span title={`Heure locale (${userTimeZone})`}><span className="text-fg-dim">LOCAL</span> <span className="num text-fg">{fmtTime(now, userTimeZone, true)}</span></span>
      <span title="Temps universel coordonné"><span className="text-fg-dim">UTC</span> <span className="num text-fg">{fmtTime(now, 'UTC', true)}</span></span>
    </div>
  );
}

export function TopBar({ onSearch, onQuickCalc }: { onSearch: () => void; onQuickCalc: () => void }) {
  const { symbol, quotes, symbols, openChart } = useStore();
  const { openEditor } = useAlerts();
  const q = quotes[symbol];
  const info = symbols.find((s) => s.symbol === symbol);
  const digits = info?.digits ?? 2;
  return (
    <header className="drag flex h-10 shrink-0 items-center gap-4 border-b border-ink-700/70 bg-ink-950 pl-4 pr-[150px]">
      <button className="no-drag flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-ink-800" onClick={() => openChart(symbol)} title="Ouvrir le graphique">
        <span className={cx('h-2 w-2 rounded-full', symbol.startsWith('XAU') ? 'bg-gold' : symbol.startsWith('BTC') ? 'bg-btc' : 'bg-accent')} />
        <span className="text-[13px] font-bold tracking-wide">{symbol}</span>
        <span className="hidden whitespace-nowrap text-[12px] text-fg-dim 2xl:inline">{info?.name}</span>
      </button>
      <div className="no-drag flex items-center gap-2 whitespace-nowrap">
        <LivePrice value={q?.last} digits={digits} className="text-[15px] font-medium" />
        <span className={cx('num text-[12px]', toneOf(q?.change))}>{fmtSigned(q?.change, digits)}</span>
        <span className={cx('num rounded px-1 text-[12px]', toneOf(q?.changePct), q && (q.changePct >= 0 ? 'bg-up-soft' : 'bg-down-soft'))}>
          {fmtPct(q?.changePct)}
        </span>
        {q && <NatureBadge nature={q.nature} />}
        <Freshness q={q} />
        {!q && info && !info.available && <span className="text-[11px] text-warn">aucune source disponible</span>}
      </div>

      <button onClick={onSearch}
        className="no-drag ml-auto flex h-7 w-[220px] shrink-0 items-center gap-2 rounded-md border border-ink-600 bg-ink-850 px-2.5 text-[12px] text-fg-dim hover:border-ink-500">
        <Icon name="search" size={17} />
        <span className="flex-1 truncate text-left">Rechercher…</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <Button size="sm" variant="ghost" icon="calculate" className="no-drag" onClick={onQuickCalc} title="Calculateur rapide (F2)">
        Calcul <Kbd>F2</Kbd>
      </Button>
      <Button size="sm" variant="ghost" icon="add_alert" className="no-drag" onClick={() => openEditor({ symbol })} title="Nouvelle alerte (F3)">
        Alerte <Kbd>F3</Kbd>
      </Button>
      <div className="no-drag"><Clock /></div>
    </header>
  );
}
