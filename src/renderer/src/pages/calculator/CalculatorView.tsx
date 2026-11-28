/** Interface du calculateur de position : saisie à gauche, résultats en panneaux distincts à droite. */
import { BUILTIN_INSTRUMENTS } from '@core/instruments';
import type { Issue, PositionResult } from '@core/position';
import { useEffect, type ReactNode } from 'react';
import { useToast } from '../../components/overlays';
import { Button, cx, Icon, NatureBadge, NumberField, NumInput } from '../../components/ui';
import { DASH, fmtLots, fmtMoney, fmtNum, fmtPct, fmtPrice, uscToUsd } from '../../lib/format';
import { useCalculator } from './useCalculator';

const RISK_PRESETS = [0.5, 1, 2, 3];

export function CalculatorView({ compact = false }: { compact?: boolean }) {
  const c = useCalculator();
  const { state, set, profile, setProfile, spec, quote, result, risk } = c;
  const toast = useToast();
  const ccy = profile.currency;
  const digits = spec.digits;
  const stepPrice = digits >= 4 ? 10 ** -(digits - 1) : digits >= 2 ? 0.1 : 1;

  const copy = async () => {
    if (!result?.ok) return;
    await navigator.clipboard.writeText(summaryText(c, result));
    toast({ tone: 'success', title: 'Résultats copiés', body: 'Le récapitulatif est dans le presse-papiers.' });
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'i') { e.preventDefault(); c.invert(); }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); void copy(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const err = (code: string) => result?.issues.some((i) => i.level === 'error' && i.code.startsWith(code));
  const quotePrice = quote ? (state.side === 'BUY' ? quote.ask : quote.bid) : null;

  return (
    <div className={cx('grid min-h-0 gap-3', compact ? 'grid-cols-[340px_1fr] p-4' : 'h-full grid-cols-[380px_1fr]')}>
      {/* ---------------- saisie ---------------- */}
      <div className="flex min-h-0 flex-col gap-3 overflow-auto rounded-lg border border-ink-700/80 bg-ink-900 p-4">
        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Actif</span>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILTIN_INSTRUMENTS.filter((i) => i.centSymbol || !compact).slice(0, compact ? 4 : 8).map((i) => (
              <button key={i.symbol} onClick={() => set('instrument', i.symbol)}
                className={cx('flex h-9 items-center gap-2 rounded-md border px-2.5 text-left text-[12px] transition-colors',
                  state.instrument === i.symbol ? 'border-accent bg-accent-soft text-fg' : 'border-ink-600 bg-ink-850 text-fg-muted hover:border-ink-500')}>
                <span className={cx('h-1.5 w-1.5 rounded-full', i.symbol.startsWith('XAU') ? 'bg-gold' : i.symbol.startsWith('BTC') ? 'bg-btc' : 'bg-accent')} />
                <span className="font-medium">{i.symbol}</span>
                {i.specStatus !== 'confirmé' && <Icon name="help" size={14} className="ml-auto text-warn" />}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-1.5">
          <div className="grid grid-cols-2 gap-1 rounded-md bg-ink-850 p-1">
            {(['BUY', 'SELL'] as const).map((s) => (
              <button key={s} onClick={() => set('side', s)}
                className={cx('h-9 rounded text-[13px] font-bold tracking-wider transition-colors',
                  state.side === s ? (s === 'BUY' ? 'bg-up text-ink-950' : 'bg-down text-white') : 'text-fg-muted hover:text-fg')}>
                {s === 'BUY' ? 'BUY · Achat' : 'SELL · Vente'}
              </button>
            ))}
          </div>
          <Button icon="swap_vert" onClick={c.invert} title="Inverser BUY / SELL en miroir des niveaux (Ctrl+I)" className="h-11">Inverser</Button>
        </div>

        <div className="grid grid-cols-[1fr_128px] gap-2">
          <NumberField label="Solde du compte" value={profile.balance} onChange={(v) => setProfile((p) => ({ ...p, balance: v }))}
            suffix={ccy} error={profile.balance === null}
            hint={profile.balance === null ? 'Saisissez le solde affiché dans MT5' : ccy === 'USC' ? uscToUsd(profile.balance) : undefined} />
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Devise</span>
            <select value={ccy} onChange={(e) => setProfile((p) => ({ ...p, currency: e.target.value }))}
              className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none focus:border-accent">
              <option value="USC">USC (Cent)</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="XOF">XOF</option>
            </select>
          </label>
        </div>

        <div>
          <NumberField label="Risque par trade" value={state.riskPct} onChange={(v) => set('riskPct', v)} suffix="%" step={0.1}
            error={state.riskPct !== null && state.riskPct > risk.maxRiskPerTradePct}
            action={<span className="normal-case tracking-normal text-fg-dim">limite du plan : {risk.maxRiskPerTradePct} %</span>} />
          <div className="mt-1.5 flex gap-1">
            {RISK_PRESETS.map((p) => (
              <button key={p} onClick={() => set('riskPct', p)}
                className={cx('h-6 flex-1 rounded text-[11px] font-medium',
                  state.riskPct === p ? 'bg-accent-soft text-accent' : 'bg-ink-850 text-fg-muted hover:text-fg',
                  p > risk.maxRiskPerTradePct && 'text-warn')}>
                {fmtNum(p, 1, 0)} %
              </button>
            ))}
          </div>
        </div>

        <NumberField label="Prix d'entrée" value={state.entry} onChange={(v) => set('entry', v)} step={stepPrice} error={err('ENTRY')}
          action={quotePrice !== null && (
            <button className="flex items-center gap-1 normal-case tracking-normal text-accent hover:underline"
              title={quote?.nature === 'DÉMO' ? 'Attention : prix de DÉMONSTRATION, pas un cours réel' : `Prix ${state.side === 'BUY' ? 'ask' : 'bid'} actuel`}
              onClick={() => set('entry', Number(quotePrice.toFixed(digits)))}>
              utiliser {fmtPrice(quotePrice, digits)} {quote && <NatureBadge nature={quote.nature} />}
            </button>
          )} />
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Stop Loss" value={state.stopLoss} onChange={(v) => set('stopLoss', v)} step={stepPrice} error={err('SL')} />
          <NumberField label="Take Profit" value={state.takeProfit} onChange={(v) => set('takeProfit', v)} step={stepPrice} error={err('TP')} />
        </div>

        <details className="group rounded-md border border-ink-700 bg-ink-850/50" open={!compact}>
          <summary className="flex h-9 cursor-pointer list-none items-center gap-2 px-3 text-[12px] text-fg-muted">
            <Icon name="tune" size={17} /> Levier et frais
            <Icon name="expand_more" size={18} className="ml-auto transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid grid-cols-2 gap-2 p-3 pt-1">
            <NumberField label="Levier 1:" value={profile.leverage} onChange={(v) => setProfile((p) => ({ ...p, leverage: v }))} />
            <NumberField label="Spread" value={state.spread} onChange={(v) => set('spread', v)} suffix="prix" step={stepPrice}
              hint={quote && quote.nature === 'TEMPS RÉEL' && quote.ask > quote.bid ? (
                <button className="text-accent hover:underline" title={quote.source} onClick={() => set('spread', Number((quote.ask - quote.bid).toFixed(digits)))}>
                  utiliser le spread actuel {fmtPrice(quote.ask - quote.bid, digits)}
                </button>
              ) : 'ask − bid, lu dans MT5'} />
            <NumberField label="Commission / lot" value={state.commission} onChange={(v) => set('commission', v)} suffix={ccy}
              hint="Aller-retour" />
            <label className="flex items-center gap-2 self-center text-[12px] text-fg-muted">
              <input type="checkbox" checked={state.includeCosts} onChange={(e) => set('includeCosts', e.target.checked)} className="accent-[var(--color-accent)]" />
              Inclure les frais dans le risque
            </label>
          </div>
        </details>

        {c.missingPairs.length > 0 && (
          <div className="rounded-md border border-warn/40 bg-warn-soft p-3">
            <div className="mb-2 flex items-center gap-2 text-[12px] text-warn"><Icon name="currency_exchange" size={17} />Taux de change requis (aucun flux réel)</div>
            {c.missingPairs.map((p) => (
              <label key={p} className="flex items-center gap-2 text-[12px]">
                <span className="w-16 font-medium">{p}</span>
                <NumInput value={state.manualRates[p] ?? null}
                  onChange={(v) => set('manualRates', { ...state.manualRates, [p]: v })}
                  className="num h-8 flex-1 rounded border border-ink-600 bg-ink-850 px-2 outline-none focus:border-accent" />
              </label>
            ))}
          </div>
        )}

        <div className="mt-auto flex gap-2 pt-1">
          <Button icon="content_copy" onClick={copy} disabled={!result?.ok} className="flex-1" title="Copier (Ctrl+Maj+C)">Copier</Button>
          <Button icon="backspace" variant="ghost" onClick={c.clear}>Effacer</Button>
        </div>
      </div>

      {/* ---------------- résultats ---------------- */}
      <Results c={c} compact={compact} />
    </div>
  );
}

function Results({ c, compact }: { c: ReturnType<typeof useCalculator>; compact: boolean }) {
  const { result: r, profile, spec, state } = c;
  const ccy = profile.currency;
  if (!r) {
    return (
      <div className="grid place-items-center rounded-lg border border-dashed border-ink-600 bg-ink-900/50 p-8 text-center">
        <div>
          <Icon name="calculate" size={42} className="text-fg-dim" />
          <p className="mt-3 text-[14px] text-fg-muted">Renseignez le solde, le risque, l'entrée et le Stop Loss.</p>
          <p className="mt-1 text-[12px] text-fg-dim">Le calcul se met à jour automatiquement à chaque modification.</p>
        </div>
      </div>
    );
  }
  const status = !r.ok ? { t: 'INCOMPLET', cls: 'bg-down-soft text-down', icon: 'block' }
    : r.complete ? { t: 'COMPLET', cls: 'bg-up-soft text-up', icon: 'verified' }
    : { t: 'ESTIMATIF', cls: 'bg-warn-soft text-warn', icon: 'help' };
  const money = (n: number | null) => (
    <>{fmtMoney(n, ccy)}{ccy === 'USC' && n !== null && <span className="ml-1.5 text-[11px] text-fg-dim">{uscToUsd(n)}</span>}</>
  );
  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
      {/* volume */}
      <div className="relative overflow-hidden rounded-lg border border-ink-700/80 bg-gradient-to-br from-ink-850 to-ink-900 p-5">
        <div className={cx('absolute inset-y-0 left-0 w-1', state.side === 'BUY' ? 'bg-up' : 'bg-down')} />
        <div className="flex items-start gap-6">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-fg-dim">
              Volume recommandé
              <span className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] tracking-wider', status.cls)}>
                <Icon name={status.icon} size={13} fill />{status.t}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="num text-[44px] font-medium leading-none">{fmtLots(r.lots)}</span>
              <span className="text-[16px] text-fg-muted">lot{(r.lots ?? 0) > 1 ? 's' : ''}</span>
            </div>
            <div className="mt-2 text-[12px] text-fg-muted">
              {r.units !== null ? <>Exposition réelle : <span className="num text-fg">{fmtNum(r.units, 6, 0)} {spec.unitLabel}</span></> : DASH}
              {r.rawLots !== null && <> · calcul brut <span className="num">{fmtNum(r.rawLots, 4)}</span> lot (arrondi vers le bas au pas {spec.volumeStep})</>}
            </div>
          </div>
          {!compact && <PriceLadder c={c} />}
        </div>
      </div>

      <div className={cx('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-4')}>
        <Stat label="Risque maximal" tone="down" icon="trending_down" value={money(r.totalLoss)}
          sub={<>cible {fmtMoney(r.riskTarget, ccy)} · réel <b className={(r.actualRiskPct ?? 0) > c.risk.maxRiskPerTradePct ? 'text-warn' : 'text-fg'}>{fmtPct(r.actualRiskPct, 2, false)}</b></>} />
        <Stat label="Gain au Take Profit" tone="up" icon="trending_up" value={money(r.netGainAtTP)}
          sub={r.grossGainAtTP !== null ? <>brut {fmtMoney(r.grossGainAtTP, ccy)} · net des frais</> : 'pas de Take Profit'} />
        <Stat label="Risk / Reward" icon="balance" value={r.rrNet !== null ? `1 : ${fmtNum(r.rrNet, 2)}` : DASH}
          tone={r.rrNet === null ? undefined : r.rrNet >= c.risk.minRR ? 'up' : 'warn'}
          sub={<RRBar rr={r.rrNet} min={c.risk.minRR} />} />
        <Stat label="Marge estimée" icon="account_balance" value={money(r.marginEstimate)}
          sub={r.notional !== null ? <>notionnel {fmtMoney(r.notional, ccy)} {profile.leverage ? `· 1:${profile.leverage}` : ''}</> : DASH} />
      </div>

      <div className={cx('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-[1.2fr_1fr]')}>
        <div className="rounded-lg border border-ink-700/80 bg-ink-900">
          <table className="w-full text-[12px]">
            <tbody className="[&_td]:h-9 [&_td]:border-b [&_td]:border-ink-700/50 [&_td]:px-3">
              <Row k="Distance entrée → Stop Loss" v={<>{fmtPrice(r.slDistance, spec.digits)} <Dim>· {r.slTicks ?? DASH} ticks{r.slPips !== null && ` · ${fmtNum(r.slPips, 1)} pips`}</Dim></>} />
              <Row k="Distance entrée → Take Profit" v={<>{fmtPrice(r.tpDistance, spec.digits)} <Dim>· {r.tpTicks ?? DASH} ticks{r.tpPips !== null && ` · ${fmtNum(r.tpPips, 1)} pips`}</Dim></>} />
              <Row k="Perte au Stop Loss (hors frais)" v={fmtMoney(r.lossAtSL, ccy)} />
              <Row k="Frais (spread + commission)" v={fmtMoney(r.costs, ccy)} />
              <Row k="Valeur d'un mouvement de 1 (prix) / lot" v={fmtMoney(r.valuePerPricePerLot, ccy, 4)} />
              <Row k="Contrat · pas · min" v={<>{fmtNum(spec.contractSize, 0)} <Dim>· {spec.volumeStep} · {spec.volumeMin}{spec.centSymbol && ' · compte Cent ×0,01'}</Dim></>} />
              {r.conversionPath.length > 0 && <Row k="Conversion" v={<Dim>{r.conversionPath.join(' · ')}</Dim>} />}
            </tbody>
          </table>
        </div>
        <Issues issues={r.issues} spec={spec.specSource} />
      </div>
    </div>
  );
}

const Dim = ({ children }: { children: ReactNode }) => <span className="text-fg-dim">{children}</span>;
const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <tr><td className="text-fg-muted">{k}</td><td className="num text-right text-fg">{v}</td></tr>
);

function Stat({ label, value, sub, tone, icon }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down' | 'warn'; icon: string }) {
  const color = tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : tone === 'warn' ? 'text-warn' : 'text-fg';
  return (
    <div className="rounded-lg border border-ink-700/80 bg-ink-900 p-3.5">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-fg-dim">
        <Icon name={icon} size={16} className={color} />{label}
      </div>
      <div className={cx('num mt-2 text-[19px] font-medium', color)}>{value}</div>
      {sub && <div className="mt-1 text-[11px] text-fg-dim">{sub}</div>}
    </div>
  );
}

function RRBar({ rr, min }: { rr: number | null; min: number }) {
  if (rr === null) return <>{DASH}</>;
  const total = 1 + Math.max(rr, 0);
  return (
    <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-ink-700" title={`Minimum souhaité 1:${min}`}>
      <span className="bg-down" style={{ width: `${100 / total}%` }} />
      <span className={rr >= min ? 'bg-up' : 'bg-warn'} style={{ width: `${(100 * Math.max(rr, 0)) / total}%` }} />
    </span>
  );
}

const ISSUE_STYLE = {
  error: { icon: 'error', cls: 'border-down/40 bg-down-soft text-down' },
  warning: { icon: 'warning', cls: 'border-warn/30 bg-warn-soft text-warn' },
  info: { icon: 'info', cls: 'border-ink-600 bg-ink-850 text-fg-muted' },
};
function Issues({ issues, spec }: { issues: Issue[]; spec: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      {issues.length === 0 && (
        <div className="flex items-center gap-2 rounded-md border border-up/30 bg-up-soft p-3 text-[12px] text-up">
          <Icon name="check_circle" fill size={18} />Aucun avertissement : les niveaux et le risque respectent votre plan.
        </div>
      )}
      {issues.map((i) => (
        <div key={i.code} className={cx('flex gap-2 rounded-md border p-2.5 text-[12px] leading-snug', ISSUE_STYLE[i.level].cls)}>
          <Icon name={ISSUE_STYLE[i.level].icon} fill size={17} className="shrink-0" />
          <span className="text-fg">{i.message}</span>
        </div>
      ))}
      <p className="px-1 text-[10px] leading-snug text-fg-dim">Fiche instrument : {spec}</p>
    </div>
  );
}

/** Échelle de prix TP / entrée / SL proportionnelle. */
function PriceLadder({ c }: { c: ReturnType<typeof useCalculator> }) {
  const { state, spec } = c;
  if (state.entry === null || state.stopLoss === null) return null;
  const levels = [state.takeProfit, state.entry, state.stopLoss].filter((x): x is number => x !== null);
  const hi = Math.max(...levels), lo = Math.min(...levels), span = hi - lo || 1;
  const H = 120, y = (p: number) => 8 + ((hi - p) / span) * (H - 16);
  const line = (p: number, color: string, label: string) => (
    <g key={label}>
      <line x1="0" x2="150" y1={y(p)} y2={y(p)} stroke={color} strokeWidth="1.5" strokeDasharray={label === 'Entrée' ? '' : '4 3'} />
      <text x="156" y={y(p) + 4} fill={color} fontSize="11" fontFamily="Roboto Mono">{label} {fmtPrice(p, spec.digits)}</text>
    </g>
  );
  return (
    <svg width="290" height={H} className="ml-auto shrink-0" aria-label="Niveaux de la position">
      {state.takeProfit !== null && <rect x="0" width="150" y={Math.min(y(state.takeProfit), y(state.entry))} height={Math.abs(y(state.takeProfit) - y(state.entry))} fill="#2ebd8522" />}
      <rect x="0" width="150" y={Math.min(y(state.stopLoss), y(state.entry))} height={Math.abs(y(state.stopLoss) - y(state.entry))} fill="#f6465d22" />
      {state.takeProfit !== null && line(state.takeProfit, 'var(--color-up)', 'TP')}
      {line(state.entry, 'var(--color-fg)', 'Entrée')}
      {line(state.stopLoss, 'var(--color-down)', 'SL')}
    </svg>
  );
}

function summaryText(c: ReturnType<typeof useCalculator>, r: PositionResult) {
  const { state, spec, profile } = c;
  const m = (n: number | null) => fmtMoney(n, profile.currency) + (profile.currency === 'USC' && n !== null ? ` (${uscToUsd(n)})` : '');
  return [
    `TRADE DESK — ${state.side} ${spec.symbol}${r.complete ? '' : ' [ESTIMATIF]'}`,
    `Entrée ${fmtPrice(state.entry, spec.digits)} · SL ${fmtPrice(state.stopLoss, spec.digits)} · TP ${fmtPrice(state.takeProfit, spec.digits)}`,
    `Volume : ${fmtLots(r.lots)} lot (${fmtNum(r.units, 6, 0)} ${spec.unitLabel})`,
    `Risque : ${m(r.totalLoss)} = ${fmtPct(r.actualRiskPct, 2, false)} du solde ${m(profile.balance)}`,
    `Gain au TP (net) : ${m(r.netGainAtTP)} · R:R 1:${fmtNum(r.rrNet, 2)}`,
    `Marge estimée : ${m(r.marginEstimate)}`,
    ...r.issues.filter((i) => i.level !== 'info').map((i) => `⚠ ${i.message}`),
  ].join('\n');
}

