/**
 * Tableau de bord. Règle : aucune statistique n'est inventée. Les modules qui dépendent du journal ou des
 * positions (étape 5) affichent « — » avec la raison, jamais un zéro trompeur.
 */
import { DEFAULT_MARKETS, marketState } from '@core/sessions';
import { useMemo, type ReactNode } from 'react';
import { Sparkline } from '../components/Sparkline';
import { Freshness } from '../components/Freshness';
import { Button, cx, Flag, Icon, NatureBadge, Panel } from '../components/ui';
import { useProfile, useStore, type PageId } from '../data/store';
import { LivePrice } from '../layout/TopBar';
import { DASH, fmtCountdown, fmtMoney, fmtNum, fmtPct, fmtPrice, fmtSigned, fmtTime, toneOf, uscToUsd } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Watchlist } from './dashboard/Watchlist';
import { useAlerts } from '../data/alerts';
import { describeAlert, distancePct } from '@core/alerts';
import { closed, computeStats, dayKey } from '@core/journal';
import { positionMetrics } from '../data/positionMetrics';
import { usePositions, useTrades, valuePerPoint } from '../data/workspace';
import { useDashboardModules } from './Settings';
import { userTimeZone } from '../lib/format';

const OVERVIEW = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'NAS100', 'SPX500', 'US30', 'DE40', 'UKOIL'];

export function Dashboard({ onQuickCalc }: { onQuickCalc: () => void }) {
  const [mods] = useDashboardModules();
  const top = [mods.hero && 'hero', mods.hero && 'hero2', mods.sessions && 'sessions'].filter(Boolean).length;
  const bottom = [mods.overview, mods.watchlist, mods.activity || mods.actions].filter(Boolean).length;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-4">
      {mods.kpi && <KpiStrip />}
      {top > 0 && (
        <div className="grid shrink-0 gap-3" style={{ gridTemplateColumns: [mods.hero && '1fr 1fr', mods.sessions && '360px'].filter(Boolean).join(' ') }}>
          {mods.hero && <HeroCard prefer={['XAUUSD', 'GC=F']} accent="gold" label="Or" instrument="XAUUSDc" />}
          {mods.hero && <HeroCard prefer={['BTCUSD', 'BTCUSDT']} accent="btc" label="Bitcoin" instrument="BTCUSDc" />}
          {mods.sessions && <SessionsNow />}
        </div>
      )}
      {bottom > 0 && (
        <div className="grid min-h-[340px] flex-1 gap-3" style={{ gridTemplateColumns: [mods.overview && 'minmax(0,1.35fr)', mods.watchlist && 'minmax(0,1fr)', (mods.activity || mods.actions) && '300px'].filter(Boolean).join(' ') }}>
          {mods.overview && <MarketOverview />}
          {mods.watchlist && <Watchlist />}
          {(mods.activity || mods.actions) && (
            <div className="flex min-h-0 flex-col gap-3">
              {mods.activity && <MarketActivity />}
              {mods.actions && <QuickActions onQuickCalc={onQuickCalc} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- KPI ----------------
function Kpi({ label, value, sub, icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; icon: string; tone?: string }) {
  return (
    <div className="h-full min-w-0 overflow-hidden px-3 py-2.5">
      <div className="flex items-center gap-1 truncate whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.06em] text-fg-dim">
        <Icon name={icon} size={14} />{label}
      </div>
      <div className={cx('num mt-1 whitespace-nowrap text-[15px] font-medium', tone)}>{value}</div>
      <div className="mt-0.5 truncate text-[11px] text-fg-dim">{sub}</div>
    </div>
  );
}

function KpiStrip() {
  const [profile] = useProfile();
  const { setPage } = useStore();
  const now = useNow();
  const states = useMemo(() => DEFAULT_MARKETS.filter((m) => m.region !== 'Forex').map((m) => ({ m, s: marketState(m, new Date(now)) })), [now]);
  const nextOpen = states.filter((x) => x.s.status !== 'OUVERT' && x.s.status !== 'PRÉ-FERMETURE' && x.s.nextOpen)
    .sort((a, b) => a.s.msToOpen! - b.s.msToOpen!)[0];
  const nextClose = states.filter((x) => x.s.status === 'OUVERT' || x.s.status === 'PRÉ-FERMETURE')
    .sort((a, b) => a.s.msToClose! - b.s.msToClose!)[0];
  const bal = profile.balance;
  const ccy = profile.currency;
  const { trades } = useTrades();
  const { positions } = usePositions();
  const { quotes } = useStore();
  const c = closed(trades);
  const today = dayKey(now, userTimeZone);
  const ws = (() => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); })();
  const pnlDay = c.filter((t) => dayKey(t.closedAt!, userTimeZone) === today).reduce((a, t) => a + t.result!, 0);
  const pnlWeek = c.filter((t) => t.closedAt! >= ws).reduce((a, t) => a + t.result!, 0);
  const st = computeStats(trades);
  const open = positions.filter((p) => p.status === 'ouverte');
  const tracked = positions.filter((p) => p.status !== 'clôturée').length;
  const openRisk = open.reduce((a, p) => a + Math.max(0, positionMetrics(p, quotes[p.symbol], valuePerPoint(p.instrument, profile)).initialRisk ?? 0), 0);
  const plannedRR = trades.filter((t) => t.stopLoss !== null && t.takeProfit !== null && t.entry !== t.stopLoss)
    .map((t) => Math.abs(t.takeProfit! - t.entry) / Math.abs(t.entry - t.stopLoss!));
  const avgRR = plannedRR.length ? plannedRR.reduce((a, b) => a + b, 0) / plannedRR.length : null;
  const journal = 'journal vide';
  return (
    <div className="grid grid-cols-[repeat(8,minmax(0,1fr))_minmax(0,1.25fr)_minmax(0,1.25fr)] divide-x divide-ink-700/60 rounded-lg border border-ink-700/80 bg-ink-900">
      <button className="text-left hover:bg-ink-850" onClick={() => setPage('calculator')} title="Modifier dans le calculateur">
        <Kpi label="Solde" icon="account_balance_wallet" value={bal === null ? DASH : fmtMoney(bal, profile.currency)}
          tone={bal === null ? 'text-warn' : ''} sub={bal === null ? <span className="text-warn">à saisir · cliquer</span> : profile.currency === 'USC' ? uscToUsd(bal) : profile.name} />
      </button>
      <Kpi label="Disponible" icon="savings" value={bal === null ? DASH : fmtMoney(bal - openRisk, ccy)} sub="solde − risque ouvert" />
      <Kpi label="Risque ouvert" icon="shield" value={open.length ? fmtMoney(openRisk, ccy) : DASH} tone={openRisk > 0 ? 'text-down' : ''}
        sub={open.length ? (bal ? `${fmtNum((openRisk / bal) * 100, 2)} % du solde` : `${open.length} position(s)`) : 'aucune position ouverte'} />
      <Kpi label="P&L jour" icon="today" value={c.length ? fmtSigned(pnlDay) : DASH} tone={toneOf(pnlDay)} sub={c.length ? ccy : journal} />
      <Kpi label="P&L semaine" icon="date_range" value={c.length ? fmtSigned(pnlWeek) : DASH} tone={toneOf(pnlWeek)} sub={c.length ? ccy : journal} />
      <Kpi label="Positions" icon="swap_vert" value={String(tracked)} sub={`${open.length} ouverte(s) · suivies`} />
      <Kpi label="Gagn. / perd." icon="leaderboard" value={st.total ? `${st.wins} / ${st.losses}` : DASH}
        sub={st.winRate !== null ? `win rate ${fmtNum(st.winRate, 1)} %` : journal} />
      <Kpi label="R:R moyen" icon="balance" value={avgRR === null ? DASH : `1:${fmtNum(avgRR, 2)}`} sub={avgRR === null ? journal : 'prévu (SL / TP du journal)'} />
      <Kpi label="Proch. ouverture" icon="door_open" value={nextOpen ? fmtCountdown(nextOpen.s.msToOpen) : DASH}
        sub={nextOpen ? `${nextOpen.m.name} · ${fmtTime(nextOpen.s.nextOpen)}` : DASH} tone="text-up" />
      <Kpi label="Proch. fermeture" icon="door_front" value={nextClose ? fmtCountdown(nextClose.s.msToClose) : DASH}
        sub={nextClose ? `${nextClose.m.name} · ${fmtTime(nextClose.s.nextClose)}` : 'aucune bourse ouverte'} tone="text-down" />
    </div>
  );
}

// ---------------- Or / BTC ----------------
/** Carte or / BTC. `prefer` : symbole du courtier d'abord ; à défaut une autre source, affichée sous SON nom (jamais substituée). */
function HeroCard({ prefer, accent, label, instrument }: { prefer: string[]; accent: 'gold' | 'btc'; label: string; instrument: string }) {
  const { quotes, symbols, openChart, setPage, setSymbol } = useStore();
  const symbol = prefer.find((s) => symbols.find((x) => x.symbol === s)?.available) ?? prefer[0];
  const info = symbols.find((s) => s.symbol === symbol);
  const q = quotes[symbol];
  const d = info?.digits ?? 2;
  const fallback = symbol !== prefer[0];
  const range = q ? q.high - q.low : 0;
  const pos = q && range > 0 ? ((q.last - q.low) / range) * 100 : 50;
  const color = accent === 'gold' ? 'var(--color-gold)' : 'var(--color-btc)';
  return (
    <div className="relative overflow-hidden rounded-lg border border-ink-700/80 bg-ink-900 p-4">
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full opacity-[0.07] blur-2xl" style={{ background: color }} />
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-full text-[15px] font-bold text-ink-950" style={{ background: color }}>
          {accent === 'gold' ? 'Au' : '₿'}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-[15px] font-bold">{symbol}</span>{q && <NatureBadge nature={q.nature} />}<Freshness q={q} /></div>
          <div className="truncate text-[12px] text-fg-dim" title={info?.source ?? undefined}>{label} · {info?.source ?? 'aucune source'}</div>
          {fallback && <div className="text-[11px] text-warn">{prefer[0]} indisponible (MT5 non connecté) : {info?.note ?? 'autre instrument'}</div>}
          {!fallback && <div className="text-[11px] text-fg-dim">Calcul de position sur {instrument}</div>}
          <div className="mt-1.5 flex gap-1">
            <Button size="sm" icon="calculate" onClick={() => { setSymbol(symbol); setPage('calculator'); }}>Calculer</Button>
            <Button size="sm" variant="primary" icon="candlestick_chart" onClick={() => openChart(symbol)}>Graphique</Button>
          </div>
        </div>
        <div className="ml-auto text-right">
          <LivePrice value={q?.last} digits={d} className="text-[26px] font-medium leading-none" />
          <div className={cx('num mt-1 text-[12px]', toneOf(q?.change))}>{fmtSigned(q?.change, d)} ({fmtPct(q?.changePct)})</div>
        </div>
      </div>
      <div className="mt-3"><Sparkline symbol={symbol} width={520} height={70} fluid /></div>
      <div className="mt-3">
        <div>
          <div className="flex justify-between text-[10px] uppercase tracking-wider text-fg-dim"><span>Bas {fmtPrice(q?.low, d)}</span><span>Plage du jour</span><span>Haut {fmtPrice(q?.high, d)}</span></div>
          <div className="relative mt-1.5 h-1.5 rounded-full bg-gradient-to-r from-down/60 via-ink-600 to-up/60">
            <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-950 bg-fg" style={{ left: `${pos}%` }} />
          </div>
          <div className="num mt-2 flex flex-wrap gap-x-4 text-[11px] text-fg-muted">
            <span>Bid <span className="text-down">{fmtPrice(q?.bid, d)}</span></span>
            <span>Ask <span className="text-up">{fmtPrice(q?.ask, d)}</span></span>
            <span>Spread {q ? fmtNum(q.ask - q.bid, d) : DASH}</span>
            <span>Ouv. {fmtPrice(q?.open, d)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------- sessions ----------------
function SessionsNow() {
  const now = useNow();
  const { setPage } = useStore();
  const fx = DEFAULT_MARKETS.filter((m) => m.region === 'Forex');
  return (
    <Panel title="Sessions Forex" icon="schedule" actions={<Button size="sm" variant="ghost" onClick={() => setPage('sessions')}>Toutes</Button>}>
      <ul className="divide-y divide-ink-700/50">
        {fx.map((m) => {
          const s = marketState(m, new Date(now), 15);
          const open = s.status === 'OUVERT' || s.status === 'PRÉ-FERMETURE';
          return (
            <li key={m.id} className="flex h-[46px] items-center gap-3 px-3">
              <span className={cx('h-2 w-2 rounded-full', open ? 'bg-up text-up animate-pulse-dot' : s.status === 'PRÉ-OUVERTURE' ? 'bg-warn' : 'bg-ink-500')} />
              <Flag code={m.flag} />
              <span className="flex-1 text-[12px]">{m.name.replace('Session de ', '')}</span>
              <span className="text-right">
                <span className={cx('block text-[10px] font-medium tracking-wider', open ? 'text-up' : 'text-fg-dim')}>{open ? 'FERME DANS' : 'OUVRE DANS'}</span>
                <span className="num text-[12px]">{fmtCountdown(open ? s.msToClose : s.msToOpen)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="px-3 pb-2 pt-1 text-[10px] text-fg-dim">L'or et le BTC restent cotés en dehors de ces sessions (BTC 24 h/24) ; la liquidité est maximale au chevauchement Londres – New York.</p>
    </Panel>
  );
}

// ---------------- marchés ----------------
function MarketOverview() {
  const { quotes, symbols, openChart, setSymbol, symbol } = useStore();
  return (
    <Panel title="Market Overview" icon="monitoring">
      <div className="h-full overflow-auto">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 bg-ink-900 text-[10px] uppercase tracking-wider text-fg-dim">
            <tr className="[&_th]:h-7 [&_th]:px-3 [&_th]:font-medium">
              <th className="text-left">Actif</th><th className="text-right">Prix</th><th className="text-right">Var.</th><th className="text-right">Var. %</th><th className="text-right">24 h</th>
            </tr>
          </thead>
          <tbody>
            {OVERVIEW.map((s) => {
              const q = quotes[s];
              const info = symbols.find((x) => x.symbol === s);
              const d = info?.digits ?? 2;
              return (
                <tr key={s} onClick={() => setSymbol(s)} onDoubleClick={() => openChart(s)}
                  className={cx('cursor-pointer border-b border-ink-700/40 hover:bg-ink-850', symbol === s && 'bg-ink-850')}>
                  <td className="h-[38px] px-3" title={info?.source ?? 'aucune source disponible'}>
                    <div className={cx('font-medium', info && !info.available && 'text-fg-dim')}>{s}</div>
                    <div className="text-[10px] text-fg-dim">{info?.available === false ? 'indisponible' : info?.name}</div>
                  </td>
                  <td className="px-1 text-right"><LivePrice value={q?.last} digits={d} /></td>
                  <td className={cx('num px-3 text-right', toneOf(q?.change))}>{fmtSigned(q?.change, d)}</td>
                  <td className="px-3 text-right">
                    <span className={cx('num inline-block min-w-[66px] rounded px-1.5 py-0.5 text-right', toneOf(q?.changePct),
                      q && (q.changePct >= 0 ? 'bg-up-soft' : 'bg-down-soft'))}>{fmtPct(q?.changePct)}</span>
                  </td>
                  <td className="px-3"><div className="flex justify-end"><Sparkline symbol={s} width={86} height={24} fill={false} /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function MarketActivity() {
  const { quotes, symbols, openChart } = useStore();
  const { alerts } = useAlerts();
  // niveaux surveillés : alertes actives dont le prix est à moins de 0,5 %
  const near = alerts.flatMap((a) => {
    const q = quotes[a.symbol];
    const d = a.active && q ? distancePct(a, q.last) : null;
    return d !== null && Math.abs(d) <= 0.5 ? [{ a, d }] : [];
  }).sort((x, y) => Math.abs(x.d) - Math.abs(y.d)).slice(0, 3);
  const list = Object.values(quotes);
  const by = (f: (q: (typeof list)[number]) => number) => [...list].sort((a, b) => f(b) - f(a));
  const gainers = by((q) => q.changePct).slice(0, 2);
  const losers = by((q) => -q.changePct).slice(0, 2);
  const vol = by((q) => (q.high - q.low) / q.last).slice(0, 2);
  const row = (q: (typeof list)[number], tag: string, tone: string, value: string) => (
    <li key={tag + q.symbol}>
      <button onClick={() => openChart(q.symbol)} className="flex h-8 w-full items-center gap-2 rounded px-2 text-[12px] hover:bg-ink-850">
        <span className={cx('w-16 text-[10px] font-medium uppercase tracking-wider', tone)}>{tag}</span>
        <span className="flex-1 text-left font-medium">{q.symbol}</span>
        <span className={cx('num', tone)}>{value}</span>
      </button>
    </li>
  );
  return (
    <Panel title="Market Activity" icon="bolt" className="min-h-0 flex-1" bodyClass="overflow-auto">
      <ul className="p-1.5">
        {gainers.map((q) => row(q, 'Hausse', 'text-up', fmtPct(q.changePct)))}
        {losers.map((q) => row(q, 'Baisse', 'text-down', fmtPct(q.changePct)))}
        {vol.map((q) => row(q, 'Volatil', 'text-warn', `${fmtNum(((q.high - q.low) / q.last) * 100, 2)} %`))}
        {near.map(({ a, d }) => (
          <li key={a.id}>
            <button onClick={() => openChart(a.symbol)} className="flex h-8 w-full items-center gap-2 rounded px-2 text-[12px] hover:bg-ink-850" title={describeAlert(a)}>
              <span className="w-16 text-[10px] font-medium uppercase tracking-wider text-accent">Niveau</span>
              <span className="flex-1 truncate text-left font-medium">{a.symbol} <span className="font-normal text-fg-dim">{a.level ?? `${a.low}–${a.high}`}</span></span>
              <span className="num text-accent">{d === 0 ? 'zone' : fmtPct(d)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="px-3 pb-2 text-[10px] text-fg-dim">
        {symbols.length ? `Calculé sur ${list.length} actifs (variation depuis la clôture précédente ; 24 h glissantes pour Binance).` : ''} « Niveau » : alerte active à moins de 0,5 % du prix.
      </p>
    </Panel>
  );
}

function QuickActions({ onQuickCalc }: { onQuickCalc: () => void }) {
  const { setPage, symbol } = useStore();
  const { openEditor } = useAlerts();
  const items: { icon: string; label: string; run?: () => void; page?: PageId; soon?: string }[] = [
    { icon: 'calculate', label: 'Calculer une position', run: onQuickCalc },
    { icon: 'candlestick_chart', label: 'Ouvrir un graphique', page: 'charts' },
    { icon: 'public', label: 'Sessions de marché', page: 'sessions' },
    { icon: 'add_alert', label: 'Ajouter une alerte (F3)', run: () => openEditor({ symbol }) },
    { icon: 'edit_note', label: 'Entrée au journal', soon: 'étape 5' },
  ];
  return (
    <Panel title="Quick Actions" icon="flash_on">
      <div className="grid grid-cols-2 gap-1.5 p-2">
        {items.map((i) => (
          <button key={i.label} disabled={!!i.soon} title={i.soon ? `Disponible à l'${i.soon}` : undefined}
            onClick={() => (i.run ? i.run() : i.page && setPage(i.page))}
            className="flex h-14 flex-col items-start justify-center gap-1 rounded-md border border-ink-700 bg-ink-850 px-2.5 text-left text-[11px] text-fg-muted transition-colors hover:border-accent/60 hover:text-fg disabled:opacity-40">
            <Icon name={i.icon} size={18} className="text-accent" />
            <span className="leading-tight">{i.label}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}
