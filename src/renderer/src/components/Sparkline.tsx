/** Mini-graphique SVG (dernières 24 h en 15 min) alimenté par l'historique du flux + dernier prix. */
import type { Timeframe } from '@core/feed';
import { useEffect, useId, useMemo, useState } from 'react';
import { client } from '../data/client';
import { useStore } from '../data/store';

const cache = new Map<string, Promise<number[]>>();
function closes(symbol: string, source: string, tf: Timeframe, n: number) {
  const k = `${symbol}|${source}|${tf}|${n}`;
  if (!cache.has(k)) cache.set(k, client.history(symbol, tf, n).then((c) => c.map((x) => x.close)).catch(() => []));
  return cache.get(k)!;
}

export function Sparkline({ symbol, width = 120, height = 36, tf = '15m', points = 96, fill = true, fluid = false }: {
  symbol: string; width?: number; height?: number; tf?: Timeframe; points?: number; fill?: boolean; fluid?: boolean;
}) {
  const { quotes, symbols } = useStore();
  const source = symbols.find((x) => x.symbol === symbol)?.source ?? '';
  const [base, setBase] = useState<number[] | null>(null);
  const gid = useId();
  useEffect(() => {
    let live = true;
    setBase(null);
    if (source) closes(symbol, source, tf, points).then((v) => live && setBase(v));
    return () => { live = false; };
  }, [symbol, source, tf, points]);
  const last = quotes[symbol]?.last;
  const series = useMemo(() => (base ? (last ? [...base.slice(0, -1), last] : base) : null), [base, last]);
  if (!series || series.length < 2) return <div style={{ width: fluid ? '100%' : width, height }} className="animate-pulse rounded bg-ink-800/60" />;
  const min = Math.min(...series), max = Math.max(...series), span = max - min || 1;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * width, height - 2 - ((v - min) / span) * (height - 4)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const up = series[series.length - 1] >= series[0];
  const color = up ? 'var(--color-up)' : 'var(--color-down)';
  return (
    <svg width={fluid ? '100%' : width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={`${d}L${width},${height}L0,${height}Z`} fill={`url(#${gid})`} />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {!fluid && <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.5" fill={color} />}
    </svg>
  );
}
