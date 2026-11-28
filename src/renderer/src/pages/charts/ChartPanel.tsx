/**
 * Un graphique Lightweight Charts : bougies / ligne / barres, indicateurs, lignes horizontales, flux en direct.
 * Les heures sont affichées dans le fuseau local de l'ordinateur (décalage appliqué aux horodatages).
 */
import { mergeTick, TIMEFRAMES, type Candle, type Timeframe } from '@core/feed';
import { atr, bollinger, ema, macd, rsi, sma, vwap, type Series } from '@core/indicators';
import {
  BarSeries, CandlestickSeries, ColorType, createChart, CrosshairMode, HistogramSeries, LineSeries, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type SeriesType, type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { client } from '../../data/client';
import { useStore } from '../../data/store';
import { usePersistent } from '../../lib/storage';
import { DASH, fmtNum, fmtPct, fmtPrice, toneOf, userTimeZone } from '../../lib/format';
import { tzOffsetMs } from '@core/sessions';
import { cx, Icon, IconButton, NatureBadge } from '../../components/ui';
import { Freshness } from '../../components/Freshness';
import { useContextMenu } from '../../components/overlays';
import { useAlerts } from '../../data/alerts';
import { DrawingLayer, type Drawing } from './DrawingLayer';

export type ChartType = 'candles' | 'line' | 'bars';
export type Tool = 'cursor' | 'hline' | 'trend' | 'rect' | 'fib' | 'note';
export interface IndicatorConfig {
  sma: { on: boolean; period: number };
  ema: { on: boolean; period: number };
  bb: { on: boolean; period: number; mult: number };
  vwap: { on: boolean };
  volume: { on: boolean };
  rsi: { on: boolean; period: number };
  macd: { on: boolean; fast: number; slow: number; signal: number };
  atr: { on: boolean; period: number };
}
export const DEFAULT_IND: IndicatorConfig = {
  sma: { on: false, period: 50 }, ema: { on: true, period: 20 }, bb: { on: false, period: 20, mult: 2 }, vwap: { on: false },
  volume: { on: true }, rsi: { on: false, period: 14 }, macd: { on: false, fast: 12, slow: 26, signal: 9 }, atr: { on: false, period: 14 },
};

/** Couleurs lues dans le thème actif (sombre ou clair). */
function themeColors() {
  const v = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  return { bg: v('--color-ink-900'), grid: v('--color-ink-800'), text: v('--color-fg-muted'), border: v('--color-ink-700'), up: v('--color-up'), down: v('--color-down') };
}
/** Heures affichées dans le fuseau choisi (paramètres), heure d'été comprise. */
const tzShift = (t: number) => t + tzOffsetMs(new Date(t * 1000), userTimeZone) / 1000;
const T = (t: number) => tzShift(t) as UTCTimestamp;
const line = (times: number[], v: Series) => v.flatMap((x, i) => (x === null ? [] : [{ time: T(times[i]), value: x }]));

export function ChartPanel({ symbol, tf, onSymbol, onTf, type, ind, tool, compact }: {
  symbol: string; tf: Timeframe; onSymbol: (s: string) => void; onTf: (t: Timeframe) => void;
  type: ChartType; ind: IndicatorConfig; tool: Tool; compact?: boolean;
}) {
  const { quotes, symbols } = useStore();
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<SeriesType> | null>(null);
  const extra = useRef<Record<string, ISeriesApi<SeriesType>>>({});
  const candlesRef = useRef<Candle[]>([]);
  const [loaded, setLoaded] = useState(0);
  const [legend, setLegend] = useState<Candle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hlines, setHlines] = usePersistent<Record<string, number[]>>('hlines', {});
  const [drawings, setDrawings] = usePersistent<Record<string, Drawing[]>>('drawings', {});
  const menu = useContextMenu();
  const { openEditor } = useAlerts();
  const mine = drawings[symbol] ?? [];
  const clearAll = () => { setHlines((h) => ({ ...h, [symbol]: [] })); setDrawings((d) => ({ ...d, [symbol]: [] })); };
  const priceLines = useRef<IPriceLine[]>([]);
  const info = symbols.find((s) => s.symbol === symbol);
  const source = info?.source ?? null;
  const digits = info?.digits ?? 2;
  const q = quotes[symbol];
  const [theme] = usePersistent<string>('theme', 'sombre');
  const cfgKey = useMemo(() => JSON.stringify({ type, ind, digits, theme }), [type, ind, digits, theme]);

  // ---- création du graphique (recréé si le type ou les indicateurs changent) ----
  useEffect(() => {
    const el = box.current!;
    const C = themeColors();
    const ch = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: C.bg }, textColor: C.text, fontFamily: 'Roboto, sans-serif', fontSize: 11,
        panes: { separatorColor: C.border, separatorHoverColor: '#3d4a61' }, attributionLogo: true },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#5d687e', labelBackgroundColor: '#2c374b' }, horzLine: { color: '#5d687e', labelBackgroundColor: '#2c374b' } },
      rightPriceScale: { borderColor: C.border },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 6 },
      localization: { locale: 'fr-FR', priceFormatter: (p: number) => fmtPrice(p, digits) },
    });
    const pf = { type: 'price' as const, precision: digits, minMove: 10 ** -digits };
    main.current = type === 'candles'
      ? ch.addSeries(CandlestickSeries, { upColor: C.up, downColor: C.down, wickUpColor: C.up, wickDownColor: C.down, borderVisible: false, priceFormat: pf })
      : type === 'bars'
        ? ch.addSeries(BarSeries, { upColor: C.up, downColor: C.down, thinBars: false, priceFormat: pf })
        : ch.addSeries(LineSeries, { color: '#5b8cff', lineWidth: 2, priceFormat: pf });
    const ex: Record<string, ISeriesApi<SeriesType>> = {};
    const ov = (color: string, w: 1 | 2 = 1, style = LineStyle.Solid) =>
      ch.addSeries(LineSeries, { color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
    if (ind.sma.on) ex.sma = ov('#e3b341', 2);
    if (ind.ema.on) ex.ema = ov('#5b8cff', 2);
    if (ind.bb.on) { ex.bbU = ov('#a78bfa'); ex.bbM = ov('#a78bfa', 1, LineStyle.Dashed); ex.bbL = ov('#a78bfa'); }
    if (ind.vwap.on) ex.vwap = ov('#22d3ee', 2);
    let pane = 0;
    if (ind.volume.on) {
      ex.vol = ch.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false }, 0);
      ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    const sub = (color: string, p: number) => ch.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: true }, p);
    if (ind.rsi.on) { pane++; ex.rsi = sub('#c084fc', pane); ex.rsi.createPriceLine({ price: 70, color: '#f6465d66', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false }); ex.rsi.createPriceLine({ price: 30, color: '#2ebd8566', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false }); }
    if (ind.macd.on) { pane++; ex.macdH = ch.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane); ex.macd = sub('#5b8cff', pane); ex.macdS = sub('#f0b90b', pane); }
    if (ind.atr.on) { pane++; ex.atr = sub('#22d3ee', pane); }
    ch.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : compact ? 0.3 : 0.22));
    extra.current = ex;
    chart.current = ch;
    ch.subscribeCrosshairMove((param) => {
      const d = param.time !== undefined ? (param.seriesData.get(main.current!) as { time: number } | undefined) : undefined;
      if (!d) { setLegend(null); return; }
      setLegend(candlesRef.current.find((c) => tzShift(c.time) === d.time) ?? null);
    });
    if (candlesRef.current.length) { applyAll(); ch.timeScale().fitContent(); }
    return () => { ch.remove(); chart.current = null; main.current = null; priceLines.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfgKey]);

  // ---- chargement de l'historique ----
  useEffect(() => {
    let live = true;
    setError(null);
    if (!source) {
      candlesRef.current = [];
      main.current?.setData([]);
      setError(symbols.length ? `Aucune source disponible pour ${symbol}` : null);
      return;
    }
    client.history(symbol, tf, 600).then((c) => {
      if (!live) return;
      candlesRef.current = c;
      applyAll();
      chart.current?.timeScale().fitContent();
      setLoaded((x) => x + 1);
    }).catch((e) => live && setError(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, tf, source]);

  // ---- ticks en direct ----
  useEffect(() => {
    if (!q || q.source !== source || !candlesRef.current.length || !main.current) return;
    const before = candlesRef.current.length;
    candlesRef.current = mergeTick(candlesRef.current, q.last, q.time, tf);
    const last = candlesRef.current[candlesRef.current.length - 1];
    main.current.update(type === 'line' ? { time: T(last.time), value: last.close } : { ...last, time: T(last.time) });
    applyIndicators(candlesRef.current.length !== before);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // ---- lignes horizontales ----
  useEffect(() => {
    const s = main.current;
    if (!s) return;
    priceLines.current.forEach((l) => s.removePriceLine(l));
    priceLines.current = (hlines[symbol] ?? []).map((p) => s.createPriceLine({ price: p, color: '#f0b90b', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' }));
  }, [hlines, symbol, cfgKey, loaded]);

  function applyAll() {
    const c = candlesRef.current;
    if (!main.current) return;
    main.current.setData(type === 'line' ? c.map((k) => ({ time: T(k.time), value: k.close })) : c.map((k) => ({ ...k, time: T(k.time) })));
    applyIndicators(true);
  }

  function applyIndicators(full: boolean) {
    const c = candlesRef.current, ex = extra.current;
    if (!c.length) return;
    const times = c.map((k) => k.time), closes = c.map((k) => k.close);
    const set = (k: string, v: Series) => ex[k]?.setData(line(times, v));
    if (ex.sma) set('sma', sma(closes, ind.sma.period));
    if (ex.ema) set('ema', ema(closes, ind.ema.period));
    if (ex.bbU) { const b = bollinger(closes, ind.bb.period, ind.bb.mult); set('bbU', b.upper); set('bbM', b.mid); set('bbL', b.lower); }
    if (ex.vwap) set('vwap', vwap(c));
    if (ex.rsi) set('rsi', rsi(closes, ind.rsi.period));
    if (ex.macd) {
      const m = macd(closes, ind.macd.fast, ind.macd.slow, ind.macd.signal);
      set('macd', m.line); set('macdS', m.signal);
      ex.macdH.setData(m.hist.flatMap((v, i) => (v === null ? [] : [{ time: T(times[i]), value: v, color: v >= 0 ? '#2ebd8599' : '#f6465d99' }])));
    }
    if (ex.atr) set('atr', atr(c, ind.atr.period));
    if (ex.vol && (full || true)) {
      ex.vol.setData(c.map((k) => ({ time: T(k.time), value: k.volume ?? 0, color: k.close >= k.open ? '#2ebd8540' : '#f6465d40' })));
    }
  }

  const onClick = (e: React.MouseEvent) => {
    if (tool !== 'hline' || !main.current || !box.current) return;
    const y = e.clientY - box.current.getBoundingClientRect().top;
    const p = main.current.coordinateToPrice(y);
    if (p === null) return;
    const price = Number(p.toFixed(digits));
    setHlines((h) => ({ ...h, [symbol]: [...(h[symbol] ?? []), price] }));
  };

  const lg = legend ?? candlesRef.current[candlesRef.current.length - 1];
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-ink-700/80 bg-ink-900">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-ink-700/60 px-2">
        <select value={symbol} onChange={(e) => onSymbol(e.target.value)} className="h-7 rounded bg-ink-850 px-1.5 text-[12px] font-bold outline-none">
          {symbols.map((s) => <option key={s.symbol} value={s.symbol} disabled={!s.available}>{s.symbol}{s.available ? '' : ' (indisponible)'}</option>)}
        </select>
        <div className="flex">
          {TIMEFRAMES.map((t) => (
            <button key={t.id} onClick={() => onTf(t.id)}
              className={cx('h-6 rounded px-1.5 text-[11px]', t.id === tf ? 'bg-ink-700 text-fg' : 'text-fg-dim hover:text-fg')}>{t.label}</button>
          ))}
        </div>
        {q && <NatureBadge nature={q.nature} className="ml-1" />}
        <Freshness q={q} />
        {source && <span className="hidden truncate text-[10px] text-fg-dim 2xl:inline">{source}</span>}
        <span className="ml-auto flex items-baseline gap-2">
          <span className="num text-[13px] font-medium">{fmtPrice(q?.last, digits)}</span>
          <span className={cx('num text-[11px]', toneOf(q?.changePct))}>{fmtPct(q?.changePct)}</span>
        </span>
        {((hlines[symbol]?.length ?? 0) > 0 || mine.length > 0) && (
          <IconButton icon="ink_eraser" title="Effacer tous les tracés de ce symbole" onClick={clearAll} />
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={box} className={cx('absolute inset-0', tool === 'hline' && 'cursor-crosshair')} onClick={onClick}
          onContextMenu={(e) => menu(e, [
            ...(() => {
              const y = e.clientY - box.current!.getBoundingClientRect().top;
              const p = main.current?.coordinateToPrice(y);
              return p == null ? [] : [{ label: `Créer une alerte à ${fmtPrice(p, digits)}`, icon: 'add_alert',
                onClick: () => openEditor({ symbol, kind: 'touch' as const, level: Number(p.toFixed(digits)) }) }];
            })(),
            { label: 'Supprimer le dernier tracé', icon: 'undo', onClick: () => setDrawings((d) => ({ ...d, [symbol]: mine.slice(0, -1) })) },
            { label: 'Supprimer la dernière ligne horizontale', icon: 'horizontal_rule', onClick: () => setHlines((h) => ({ ...h, [symbol]: (h[symbol] ?? []).slice(0, -1) })) },
            { label: 'Effacer tous les tracés', icon: 'ink_eraser', danger: true, onClick: clearAll },
          ])} />
        {loaded > 0 && (
          <DrawingLayer chart={chart} series={main} candles={candlesRef} tf={tf} tool={tool} drawings={mine} digits={digits}
            onAdd={(d) => setDrawings((all) => ({ ...all, [symbol]: [...(all[symbol] ?? []), d] }))} />
        )}
        <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap gap-x-3 text-[11px]">
          {lg ? (<>
            <span className="text-fg-dim">{new Date(lg.time * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: userTimeZone })}</span>
            <span>O <span className="num">{fmtPrice(lg.open, digits)}</span></span>
            <span>H <span className="num text-up">{fmtPrice(lg.high, digits)}</span></span>
            <span>B <span className="num text-down">{fmtPrice(lg.low, digits)}</span></span>
            <span>C <span className="num">{fmtPrice(lg.close, digits)}</span></span>
            <span className={toneOf(lg.close - lg.open)}>{fmtPct(((lg.close - lg.open) / lg.open) * 100)}</span>
            {lg.volume !== null && ind.volume.on && <span className="text-fg-dim">Vol {fmtNum(lg.volume, 0)}</span>}
          </>) : <span className="text-fg-dim">{DASH}</span>}
        </div>
        {error && <div className="absolute inset-0 z-20 grid place-items-center bg-ink-900/80 text-[12px] text-down"><span className="flex items-center gap-2"><Icon name="error" /> {error}</span></div>}
      </div>
    </div>
  );
}
