/**
 * Calque de dessin au-dessus du graphique : lignes de tendance, rectangles de zone, Fibonacci, annotations.
 * Chaque point est ancré en (temps UTC réel, prix) ; la position écran est recalculée à chaque zoom,
 * défilement ou changement d'échelle. Les tracés sont sauvegardés par symbole.
 */
import type { Candle, Timeframe } from '@core/feed';
import { tfSeconds } from '@core/feed';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { fmtPrice } from '../../lib/format';

export type DrawKind = 'trend' | 'rect' | 'fib' | 'note';
export interface Pt { t: number; p: number }
export interface Drawing { id: string; kind: DrawKind; a: Pt; b?: Pt; text?: string }

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Temps (s UTC) → indice logique fractionnaire sur les bougies (extrapolé hors des données). */
export function timeToLogical(c: Candle[], t: number, tf: Timeframe): number {
  if (!c.length) return 0;
  const sec = tfSeconds(tf);
  if (t <= c[0].time) return (t - c[0].time) / sec;
  const n = c.length - 1;
  if (t >= c[n].time) return n + (t - c[n].time) / sec;
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m].time <= t) lo = m; else hi = m; }
  return lo + (t - c[lo].time) / (c[hi].time - c[lo].time);
}

/** Indice logique → temps (s UTC), inverse de `timeToLogical`. */
export function logicalToTime(c: Candle[], l: number, tf: Timeframe): number {
  if (!c.length) return 0;
  const sec = tfSeconds(tf);
  const n = c.length - 1;
  if (l <= 0) return c[0].time + l * sec;
  if (l >= n) return c[n].time + (l - n) * sec;
  const i = Math.floor(l);
  return c[i].time + (l - i) * (c[i + 1].time - c[i].time);
}

export function DrawingLayer({ chart, series, candles, tf, tool, drawings, digits, onAdd }: {
  chart: RefObject<IChartApi | null>; series: RefObject<ISeriesApi<SeriesType> | null>; candles: RefObject<Candle[]>;
  tf: Timeframe; tool: string; drawings: Drawing[]; digits: number; onAdd: (d: Drawing) => void;
}) {
  const [, setFrame] = useState(0);
  const [pending, setPending] = useState<Pt | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [note, setNote] = useState<{ pt: Pt; x: number; y: number } | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const drawing = ['trend', 'rect', 'fib', 'note'].includes(tool);

  // nouveau rendu quand la vue change (zoom, défilement, échelle des prix)
  useEffect(() => {
    const ch = chart.current;
    if (!ch) return;
    const redraw = () => setFrame((f) => f + 1);
    ch.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    const t = setInterval(redraw, 300);
    return () => { ch.timeScale().unsubscribeVisibleLogicalRangeChange(redraw); clearInterval(t); };
  }, [chart, chart.current]);
  useEffect(() => { setPending(null); setHover(null); setNote(null); }, [tool]);

  const ch = chart.current, s = series.current, c = candles.current ?? [];
  if (!ch || !s) return null;
  const X = (t: number) => ch.timeScale().logicalToCoordinate(timeToLogical(c, t, tf) as never);
  const Y = (p: number) => s.priceToCoordinate(p);
  const toPt = (x: number, y: number): Pt | null => {
    const l = ch.timeScale().coordinateToLogical(x);
    const p = s.coordinateToPrice(y);
    return l === null || p === null ? null : { t: logicalToTime(c, l, tf), p: Number(p.toFixed(digits)) };
  };
  const local = (e: React.MouseEvent) => { const r = box.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };

  const onClick = (e: React.MouseEvent) => {
    const [x, y] = local(e);
    const pt = toPt(x, y);
    if (!pt) return;
    if (tool === 'note') { setNote({ pt, x, y }); return; }
    if (!pending) { setPending(pt); return; }
    onAdd({ id: `${Date.now()}`, kind: tool as DrawKind, a: pending, b: pt });
    setPending(null);
  };

  const render = (d: Drawing, preview = false) => {
    const xa = X(d.a.t), ya = Y(d.a.p);
    if (xa === null || ya === null) return null;
    const op = preview ? 0.6 : 1;
    if (d.kind === 'note') {
      return (
        <g key={d.id} opacity={op}>
          <circle cx={xa} cy={ya} r="3" fill="#f0b90b" />
          <rect x={xa + 6} y={ya - 11} width={Math.max(30, (d.text?.length ?? 0) * 6.4 + 12)} height="20" rx="4" fill="#18202e" stroke="#f0b90b66" />
          <text x={xa + 12} y={ya + 3} fontSize="11" fill="#dfe4ec" fontFamily="Roboto">{d.text}</text>
        </g>
      );
    }
    if (!d.b) return null;
    const xb = X(d.b.t), yb = Y(d.b.p);
    if (xb === null || yb === null) return null;
    if (d.kind === 'trend') {
      return <line key={d.id} x1={xa} y1={ya} x2={xb} y2={yb} stroke="#5b8cff" strokeWidth="2" opacity={op} />;
    }
    if (d.kind === 'rect') {
      const up = d.b.p >= d.a.p;
      return (
        <g key={d.id} opacity={op}>
          <rect x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(xb - xa)} height={Math.abs(yb - ya)}
            fill={up ? '#2ebd851f' : '#f6465d1f'} stroke={up ? '#2ebd8599' : '#f6465d99'} />
          <text x={Math.min(xa, xb) + 4} y={Math.min(ya, yb) + 12} fontSize="10" fill="#8f9ab0" fontFamily="Roboto Mono">
            {fmtPrice(Math.max(d.a.p, d.b.p), digits)} – {fmtPrice(Math.min(d.a.p, d.b.p), digits)}
          </text>
        </g>
      );
    }
    // Fibonacci : niveaux de retracement entre a (0 %) et b (100 %)
    const x0 = Math.min(xa, xb);
    const width = box.current ? box.current.clientWidth - x0 - 60 : 400;
    return (
      <g key={d.id} opacity={op}>
        <line x1={xa} y1={ya} x2={xb} y2={yb} stroke="#8f9ab0" strokeDasharray="3 3" />
        {FIB_LEVELS.map((lv) => {
          const price = d.a.p + (d.b!.p - d.a.p) * lv;
          const y = Y(price);
          if (y === null) return null;
          const color = lv === 0.618 || lv === 0.5 ? '#f0b90b' : '#a78bfa';
          return (
            <g key={lv}>
              <line x1={x0} x2={x0 + width} y1={y} y2={y} stroke={color} strokeOpacity="0.7" />
              <text x={x0 + 4} y={y - 3} fontSize="10" fill={color} fontFamily="Roboto Mono">{(lv * 100).toFixed(1)} % · {fmtPrice(price, digits)}</text>
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <>
      <svg ref={box} className={drawing ? 'absolute inset-0 z-10 h-full w-full cursor-crosshair' : 'pointer-events-none absolute inset-0 z-10 h-full w-full'}
        onClick={drawing ? onClick : undefined}
        onMouseMove={drawing && pending ? (e) => { const [x, y] = local(e); setHover(toPt(x, y)); } : undefined}>
        {drawings.map((d) => render(d))}
        {pending && hover && render({ id: 'preview', kind: tool as DrawKind, a: pending, b: hover }, true)}
        {pending && (() => { const x = X(pending.t), y = Y(pending.p); return x !== null && y !== null ? <circle cx={x} cy={y} r="4" fill="#5b8cff" /> : null; })()}
      </svg>
      {note && (
        <input autoFocus placeholder="Annotation… (Entrée)" className="absolute z-20 h-7 w-56 rounded border border-warn bg-ink-850 px-2 text-[12px] outline-none"
          style={{ left: note.x + 6, top: note.y - 14 }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setNote(null);
            if (e.key === 'Enter') {
              const text = e.currentTarget.value.trim().slice(0, 80);
              if (text) onAdd({ id: `${Date.now()}`, kind: 'note', a: note.pt, text });
              setNote(null);
            }
          }} />
      )}
    </>
  );
}
