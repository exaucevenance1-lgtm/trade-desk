/**
 * Horaires des marchés : vue mondiale (jour / nuit réels), frise des séances sur 24 h dans le fuseau local,
 * cartes par région avec statut lumineux et comptes à rebours. Tous les calculs viennent de core/sessions.
 */
import { DEFAULT_MARKETS, marketState, sessionsBetween, zonedTimeToUtc, type MarketDef, type MarketState } from '@core/sessions';
import { useMemo } from 'react';
import { cx, Flag, Icon } from '../components/ui';
import { fmtCountdown, fmtDay, fmtTime, userTimeZone } from '../lib/format';
import { useNow } from '../lib/useNow';
import { PageHeader } from './PageHeader';
import { worldDots } from './sessions/worldDots';

/** Longitude des places (pour la vue mondiale). */
const LON: Record<string, number> = {
  LSE: -0.1, EPA: 2.35, XETRA: 8.68, NYSE: -74, NASDAQ: -74, TSX: -79.4, TSE: 139.7, SSE: 121.5, HKEX: 114.2, SGX: 103.8, ASX: 151.2,
};
const LAT: Record<string, number> = { LSE: 51.5, EPA: 48.9, XETRA: 50.1, NYSE: 40.7, NASDAQ: 40.7, TSX: 43.7, TSE: 35.7, SSE: 31.2, HKEX: 22.3, SGX: 1.35, ASX: -33.9 };

const STATUS_STYLE: Record<MarketState['status'], { dot: string; pill: string }> = {
  'OUVERT': { dot: 'bg-up text-up', pill: 'bg-up-soft text-up' },
  'PRÉ-FERMETURE': { dot: 'bg-warn text-warn', pill: 'bg-warn-soft text-warn' },
  'PRÉ-OUVERTURE': { dot: 'bg-accent text-accent', pill: 'bg-accent-soft text-accent' },
  'PAUSE': { dot: 'bg-warn/70 text-warn', pill: 'bg-warn-soft text-warn' },
  'FERMÉ': { dot: 'bg-ink-500 text-ink-500', pill: 'bg-ink-800 text-fg-dim' },
};
const isOpen = (s: MarketState) => s.status === 'OUVERT' || s.status === 'PRÉ-FERMETURE';

export function Sessions() {
  const now = useNow();
  const states = useMemo(() => DEFAULT_MARKETS.map((m) => ({ m, s: marketState(m, new Date(now)) })), [now]);
  const openCount = states.filter((x) => x.m.region !== 'Forex' && isOpen(x.s)).length;
  const regions = ['Europe', 'Amérique du Nord', 'Asie', 'Océanie'] as const;
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 [&>*]:shrink-0">
      <PageHeader icon="public" title="Market Sessions"
        subtitle={<>Fuseau local : {userTimeZone} · heures d'été / d'hiver appliquées automatiquement (base IANA) · {openCount} bourse{openCount > 1 ? 's' : ''} ouverte{openCount > 1 ? 's' : ''}</>}
        right={<span className="flex items-center gap-1.5 rounded-md border border-warn/30 bg-warn-soft px-2 py-1 text-[11px] text-warn">
          <Icon name="event_busy" size={15} />Jours fériés non chargés : un jour férié peut apparaître « ouvert »
        </span>} />
      <WorldView now={now} states={states} />
      <Timeline now={now} />
      <div className="grid grid-cols-4 gap-3">
        {regions.map((r) => (
          <div key={r} className="flex flex-col gap-2">
            <h3 className="px-1 text-[11px] font-medium uppercase tracking-[0.1em] text-fg-dim">{r}</h3>
            {states.filter((x) => x.m.region === r).map((x) => <MarketCard key={x.m.id} m={x.m} s={x.s} />)}
          </div>
        ))}
      </div>
      <div>
        <h3 className="mb-2 px-1 text-[11px] font-medium uppercase tracking-[0.1em] text-fg-dim">Sessions Forex (conventions de marché)</h3>
        <div className="grid grid-cols-4 gap-3">
          {states.filter((x) => x.m.region === 'Forex').map((x) => <MarketCard key={x.m.id} m={x.m} s={x.s} />)}
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-ink-600 p-3 text-[12px] text-fg-dim">
        <Icon name="notifications" size={18} />
        Alertes de session (60 / 30 / 15 / 5 min avant l'ouverture, 30 / 15 / 5 min avant la fermeture, délais et son personnalisables) : page Price Alerts, colonne de droite.
      </div>
    </div>
  );
}

function MarketCard({ m, s }: { m: MarketDef; s: MarketState }) {
  const st = STATUS_STYLE[s.status];
  const open = isOpen(s);
  const tzOpen = (hm: string) => {
    const [y, mo, d] = s.localDate.split('-').map(Number);
    const [h, mi] = hm.split(':').map(Number);
    return fmtTime(zonedTimeToUtc(y, mo, d, h, mi, m.timeZone));
  };
  return (
    <div className={cx('rounded-lg border bg-ink-900 p-3 transition-colors', open ? 'border-up/30' : 'border-ink-700/80')}>
      <div className="flex items-center gap-2">
        <Flag code={m.flag} className="text-[15px]" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{m.name}</div>
          <div className="text-[11px] text-fg-dim">{m.country} · {m.timeZone}</div>
        </div>
        <span className={cx('h-2.5 w-2.5 rounded-full', st.dot, open && 'animate-pulse-dot')} />
      </div>
      <div className="mt-3 flex items-end justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-fg-dim">Heure locale</div>
          <div className="num text-[20px] leading-tight">{s.localTime.slice(0, 5)}<span className="text-[12px] text-fg-dim">:{s.localTime.slice(6)}</span></div>
        </div>
        <span className={cx('rounded px-2 py-0.5 text-[10px] font-bold tracking-wider', st.pill)}>{s.status}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 border-t border-ink-700/60 pt-2 text-[11px]">
        <div>
          <div className="text-fg-dim">Ouverture</div>
          <div className="num">{m.open}</div>
          <div className="num text-[10px] text-fg-dim">{tzOpen(m.open)} chez vous</div>
        </div>
        <div>
          <div className="text-fg-dim">Fermeture</div>
          <div className="num">{m.close}</div>
          <div className="num text-[10px] text-fg-dim">{tzOpen(m.close)} chez vous</div>
        </div>
        <div>
          <div className="text-fg-dim">{open ? 'Ferme dans' : 'Ouvre dans'}</div>
          <div className={cx('num text-[13px] font-medium', open ? 'text-down' : 'text-up')}>{fmtCountdown(open ? s.msToClose : s.msToOpen)}</div>
        </div>
        <div>
          <div className="text-fg-dim">Prochaine séance</div>
          <div className="num">{fmtDay(s.nextOpen)} {fmtTime(s.nextOpen)}</div>
        </div>
      </div>
      {m.breaks && <div className="mt-1.5 text-[10px] text-fg-dim">Pause : {m.breaks.map((b) => `${b.start}–${b.end}`).join(', ')} (heure locale)</div>}
    </div>
  );
}

/** Frise des séances sur la journée locale de l'utilisateur. */
function Timeline({ now }: { now: number }) {
  const d = new Date(now);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: userTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-').map(Number);
  const start = zonedTimeToUtc(parts[0], parts[1], parts[2], 0, 0, userTimeZone).getTime();
  const end = start + 86400e3;
  const pct = (t: number) => ((t - start) / 86400e3) * 100;
  const rows = DEFAULT_MARKETS;
  const none = rows.every((m) => sessionsBetween(m, start, end).length === 0);
  return (
    <div className="rounded-lg border border-ink-700/80 bg-ink-900 p-3">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-muted">
        <Icon name="view_timeline" size={17} className="text-fg-dim" />Frise des séances — {fmtDay(now)} (heure locale)
        {none && <span className="ml-2 normal-case tracking-normal text-warn">Aucune séance aujourd'hui (week-end)</span>}
      </div>
      <div className="relative">
        <div className="ml-[170px] flex justify-between text-[10px] text-fg-dim">
          {Array.from({ length: 13 }, (_, i) => <span key={i} className="num w-0 text-center">{String(i * 2).padStart(2, '0')}h</span>)}
        </div>
        <div className="mt-1 flex flex-col gap-[3px]">
          {rows.map((m) => (
            <div key={m.id} className="flex h-[17px] items-center">
              <span className="flex w-[170px] shrink-0 items-center gap-1.5 truncate pr-2 text-[11px] text-fg-muted">
                <Flag code={m.flag} className="text-[10px]" />{m.region === 'Forex' ? m.name : m.id}
              </span>
              <div className="relative h-full flex-1 rounded-sm bg-ink-850">
                {sessionsBetween(m, start, end).map(([a, b]) => (
                  <span key={a} className={cx('absolute inset-y-[3px] rounded-sm', m.region === 'Forex' ? 'bg-accent/50' : now >= a && now < b ? 'bg-up/70' : 'bg-up/25')}
                    style={{ left: `${pct(a)}%`, width: `${pct(b) - pct(a)}%` }} title={`${fmtTime(a)} – ${fmtTime(b)}`} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="pointer-events-none absolute bottom-0 top-4 ml-[170px] w-[calc(100%-170px)]">
          <div className="absolute bottom-0 top-0 w-px bg-warn shadow-[0_0_6px_#f0b90b]" style={{ left: `${pct(now)}%` }}>
            <span className="num absolute -top-4 -translate-x-1/2 rounded bg-warn px-1 text-[9px] font-bold text-ink-950">{fmtTime(now)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Vue mondiale : places positionnées par longitude/latitude, zone de nuit calculée depuis le soleil. */
function WorldView({ now, states }: { now: number; states: { m: MarketDef; s: MarketState }[] }) {
  const W = 1000, H = 220;
  const x = (lon: number) => ((lon + 180) / 360) * W;
  const y = (lat: number) => ((74 - lat) / 132) * H;
  const dots = useMemo(() => worldDots(), []);
  const d = new Date(now);
  const utcH = d.getUTCHours() + d.getUTCMinutes() / 60;
  const sunLon = (12 - utcH) * 15; // longitude où il est midi solaire
  const nightCenter = ((sunLon + 180 + 540) % 360) - 180;
  const night = (c: number) => <rect x={x(c) - W / 4} y="0" width={W / 2} height={H} fill="url(#night)" />;
  const markets = states.filter((s) => LON[s.m.id] !== undefined && s.m.id !== 'NASDAQ');
  return (
    <div className="overflow-hidden rounded-lg border border-ink-700/80 bg-ink-900">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-[220px] w-full" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="night" x1="0" x2="1">
            <stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="0.25" stopColor="#020409" stopOpacity="0.7" />
            <stop offset="0.75" stopColor="#020409" stopOpacity="0.7" /><stop offset="1" stopColor="#000" stopOpacity="0" />
          </linearGradient>
        </defs>
        {dots.map(([lo, la]) => <circle key={`${lo},${la}`} cx={x(lo)} cy={y(la)} r="2.1" fill="#2c374b" />)}
        {[-120, -60, 0, 60, 120].map((l) => <line key={l} x1={x(l)} x2={x(l)} y1="0" y2={H} stroke="#18202e" />)}
        {night(nightCenter)}{night(nightCenter - 360)}{night(nightCenter + 360)}
        <line x1={x(sunLon)} x2={x(sunLon)} y1="0" y2={H} stroke="#f0b90b" strokeOpacity="0.35" strokeDasharray="3 4" />
        {markets.map(({ m, s }) => {
          const open = isOpen(s);
          const cx0 = x(LON[m.id]), cy0 = y(LAT[m.id]);
          const left = ['TSX', 'LSE', 'SSE'].includes(m.id);
          return (
            <g key={m.id}>
              {open && <circle cx={cx0} cy={cy0} r="9" fill="#2ebd85" opacity="0.18"><animate attributeName="r" values="5;12;5" dur="2.4s" repeatCount="indefinite" /></circle>}
              <circle cx={cx0} cy={cy0} r="4" fill={open ? '#2ebd85' : s.status === 'PRÉ-OUVERTURE' ? '#5b8cff' : '#3d4a61'} stroke="#0b0f17" strokeWidth="1.5" />
              <text x={cx0 + (left ? -8 : 8)} y={cy0 + 4} textAnchor={left ? 'end' : 'start'} fontSize="11" fontFamily="Roboto" fill={open ? '#dfe4ec' : '#5d687e'}>
                {m.id === 'NYSE' ? 'NYSE · NASDAQ' : m.id === 'LSE' ? 'LSE · EPA · XETRA' : ['EPA', 'XETRA'].includes(m.id) ? '' : m.id}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex gap-4 border-t border-ink-700/60 px-3 py-1.5 text-[10px] text-fg-dim">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-up" />Ouvert</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" />Pré-ouverture</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-ink-500" />Fermé</span>
        <span>Zone sombre : nuit · ligne jaune : midi solaire</span>
      </div>
    </div>
  );
}
