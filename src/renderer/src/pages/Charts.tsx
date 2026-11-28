/** Espace graphiques : 1, 2 ou 4 graphiques, type de tracé, indicateurs paramétrables, outils de dessin. */
import type { Timeframe } from '@core/feed';
import { useEffect, useState, type ReactNode } from 'react';
import { cx, Icon, NumInput, Segmented } from '../components/ui';
import { useStore } from '../data/store';
import { usePersistent } from '../lib/storage';
import { ChartPanel, DEFAULT_IND, type ChartType, type IndicatorConfig, type Tool } from './charts/ChartPanel';

type Layout = '1' | '2' | '4';
interface Slot { symbol: string; tf: Timeframe }
const DEFAULT_SLOTS: Slot[] = [
  { symbol: 'XAUUSD', tf: '15m' }, { symbol: 'BTCUSD', tf: '15m' }, { symbol: 'XAUUSD', tf: '1h' }, { symbol: 'BTCUSD', tf: '1h' },
];

export function Charts() {
  const { symbol, setSymbol } = useStore();
  const [layout, setLayout] = usePersistent<Layout>('chart-layout', '1');
  const [slots, setSlots] = usePersistent<Slot[]>('chart-slots', DEFAULT_SLOTS);
  const [type, setType] = usePersistent<ChartType>('chart-type', 'candles');
  const [ind, setInd] = usePersistent<IndicatorConfig>('chart-ind', DEFAULT_IND);
  const [tool, setTool] = useState<Tool>('cursor');
  const [showInd, setShowInd] = useState(false);

  // le premier graphique suit le symbole sélectionné dans l'application
  useEffect(() => { setSlots((s) => (s[0].symbol === symbol ? s : [{ ...s[0], symbol }, ...s.slice(1)])); }, [symbol]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') setTool('cursor');
      if (e.altKey && e.key.toLowerCase() === 'h') { e.preventDefault(); setTool((t) => (t === 'hline' ? 'cursor' : 'hline')); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const n = Number(layout);
  const upd = (i: number, p: Partial<Slot>) => {
    setSlots((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
    if (i === 0 && p.symbol) setSymbol(p.symbol);
  };
  const tools: { id: Tool | string; icon: string; label: string; ready: boolean }[] = [
    { id: 'cursor', icon: 'arrow_selector_tool', label: 'Curseur (Échap)', ready: true },
    { id: 'hline', icon: 'horizontal_rule', label: 'Ligne horizontale / support-résistance (Alt+H)', ready: true },
    { id: 'trend', icon: 'show_chart', label: 'Ligne de tendance (2 clics)', ready: true },
    { id: 'rect', icon: 'rectangle', label: 'Rectangle de zone (2 clics)', ready: true },
    { id: 'fib', icon: 'stacked_bar_chart', label: 'Retracement de Fibonacci (2 clics : 0 % puis 100 %)', ready: true },
    { id: 'note', icon: 'sticky_note_2', label: 'Annotation (1 clic puis texte)', ready: true },
  ];

  return (
    <div className="flex h-full min-h-0 gap-2 p-3">
      <div className="flex w-10 shrink-0 flex-col items-center gap-1 rounded-lg border border-ink-700/80 bg-ink-900 py-2">
        {tools.map((t) => (
          <button key={t.id} title={t.label} disabled={!t.ready} onClick={() => setTool(t.id as Tool)}
            className={cx('grid h-8 w-8 place-items-center rounded-md transition-colors disabled:opacity-30',
              tool === t.id ? 'bg-accent-soft text-accent' : 'text-fg-dim hover:bg-ink-700 hover:text-fg')}>
            <Icon name={t.icon} size={19} />
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex h-10 shrink-0 items-center gap-3 rounded-lg border border-ink-700/80 bg-ink-900 px-2">
          <Segmented value={type} onChange={setType} size="sm" options={[
            { value: 'candles', label: <span className="flex items-center gap-1"><Icon name="candlestick_chart" size={15} />Bougies</span> },
            { value: 'bars', label: <span className="flex items-center gap-1"><Icon name="bar_chart" size={15} />Barres</span> },
            { value: 'line', label: <span className="flex items-center gap-1"><Icon name="show_chart" size={15} />Ligne</span> },
          ]} />
          <div className="relative">
            <button onClick={() => setShowInd(!showInd)}
              className={cx('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px]', showInd ? 'bg-ink-700 text-fg' : 'text-fg-muted hover:bg-ink-800')}>
              <Icon name="function" size={17} /> Indicateurs
              <span className="rounded bg-ink-700 px-1 text-[10px]">{Object.values(ind).filter((x) => x.on).length}</span>
            </button>
            {showInd && <IndicatorMenu ind={ind} setInd={setInd} onClose={() => setShowInd(false)} />}
          </div>
          {tool !== 'cursor' && <span className="text-[11px] text-warn">{tool === 'hline' || tool === 'note' ? 'Cliquez sur le graphique' : 'Cliquez le premier point puis le second'} · Échap pour quitter · clic droit : supprimer</span>}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[11px] text-fg-dim">Disposition</span>
            <Segmented value={layout} onChange={setLayout} size="sm" options={[
              { value: '1', label: <Icon name="crop_square" size={16} />, title: '1 graphique' },
              { value: '2', label: <Icon name="splitscreen_right" size={16} />, title: '2 graphiques' },
              { value: '4', label: <Icon name="grid_view" size={16} />, title: '4 graphiques' },
            ]} />
          </div>
        </div>
        <div className={cx('grid min-h-0 flex-1 gap-2', n === 1 ? 'grid-cols-1' : n === 2 ? 'grid-cols-2' : 'grid-cols-2 grid-rows-2')}>
          {slots.slice(0, n).map((s, i) => (
            <ChartPanel key={i} symbol={s.symbol} tf={s.tf} type={type} ind={ind} tool={tool} compact={n === 4}
              onSymbol={(v) => upd(i, { symbol: v })} onTf={(v) => upd(i, { tf: v })} />
          ))}
        </div>
      </div>
    </div>
  );
}

function IndicatorMenu({ ind, setInd, onClose }: { ind: IndicatorConfig; setInd: (f: (p: IndicatorConfig) => IndicatorConfig) => void; onClose: () => void }) {
  useEffect(() => {
    const h = () => onClose();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    // phase de capture : le canvas du graphique intercepte les événements souris
    const t = setTimeout(() => window.addEventListener('pointerdown', h, true), 0);
    window.addEventListener('keydown', k);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', h, true); window.removeEventListener('keydown', k); };
  }, [onClose]);
  const toggle = (k: keyof IndicatorConfig) => setInd((p) => ({ ...p, [k]: { ...p[k], on: !p[k].on } }));
  const param = <K extends keyof IndicatorConfig>(k: K, f: string, v: number | null) => {
    if (v === null || v <= 0) return;
    setInd((p) => ({ ...p, [k]: { ...p[k], [f]: v } }));
  };
  const ctx: MenuCtx = { ind, toggle, param };
  return (
    <div className="absolute left-0 top-9 z-30 w-[300px] rounded-lg border border-ink-600 bg-ink-850 p-1 shadow-2xl shadow-black/60 animate-fade-in"
      onPointerDownCapture={(e) => e.nativeEvent.stopImmediatePropagation()}>
      <div className="px-2 pb-1 pt-1.5 text-[10px] uppercase tracking-wider text-fg-dim">Sur le prix</div>
      <Row c={ctx} k="sma" label="Moyenne mobile simple (SMA)"><P c={ctx} k="sma" f="period" /></Row>
      <Row c={ctx} k="ema" label="Moyenne mobile exponentielle (EMA)"><P c={ctx} k="ema" f="period" /></Row>
      <Row c={ctx} k="bb" label="Bollinger Bands"><P c={ctx} k="bb" f="period" /><P c={ctx} k="bb" f="mult" /></Row>
      <Row c={ctx} k="vwap" label="VWAP (journalier)" />
      <Row c={ctx} k="volume" label="Volume" />
      <div className="px-2 pb-1 pt-2 text-[10px] uppercase tracking-wider text-fg-dim">Panneaux séparés</div>
      <Row c={ctx} k="rsi" label="RSI"><P c={ctx} k="rsi" f="period" /></Row>
      <Row c={ctx} k="macd" label="MACD"><P c={ctx} k="macd" f="fast" /><P c={ctx} k="macd" f="slow" /><P c={ctx} k="macd" f="signal" /></Row>
      <Row c={ctx} k="atr" label="ATR"><P c={ctx} k="atr" f="period" /></Row>
      <p className="px-2 pb-1.5 pt-1 text-[10px] text-fg-dim">Volume et VWAP du flux démo : générés. Avec un flux réel sans volume (or au comptant), le VWAP n'est pas calculé.</p>
    </div>
  );
}

interface MenuCtx {
  ind: IndicatorConfig;
  toggle: (k: keyof IndicatorConfig) => void;
  param: <K extends keyof IndicatorConfig>(k: K, f: string, v: number | null) => void;
}
function Row({ c, k, label, children }: { c: MenuCtx; k: keyof IndicatorConfig; label: string; children?: ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-2 px-2">
      <label className="flex flex-1 cursor-pointer items-center gap-2 text-[12px]">
        <input type="checkbox" checked={c.ind[k].on} onChange={() => c.toggle(k)} className="accent-[var(--color-accent)]" />{label}
      </label>
      {children}
    </div>
  );
}
function P({ c, k, f }: { c: MenuCtx; k: keyof IndicatorConfig; f: string }) {
  return (
    <NumInput value={(c.ind[k] as unknown as Record<string, number>)[f]} onChange={(v) => c.param(k, f, v)}
      className="num h-6 w-12 rounded border border-ink-600 bg-ink-850 px-1 text-center text-[11px] outline-none focus:border-accent" />
  );
}
