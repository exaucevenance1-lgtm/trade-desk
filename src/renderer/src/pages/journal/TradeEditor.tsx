/** Saisie / modification d'un trade du journal (résultat calculé par le moteur ou saisi depuis le relevé MT5). */
import { BUILTIN_INSTRUMENTS } from '@core/instruments';
import { tradeResult, type Trade } from '@core/journal';
import type { Side } from '@core/position';
import { useEffect, useState } from 'react';
import { useToast } from '../../components/overlays';
import { Button, cx, Icon, NumberField } from '../../components/ui';
import { client } from '../../data/client';
import { useProfile } from '../../data/store';
import { valuePerPoint } from '../../data/workspace';
import { fmtMoney, uscToUsd } from '../../lib/format';

const toLocal = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

export function emptyTrade(currency: string): Trade {
  const now = Date.now();
  return { id: `tr-${now.toString(36)}`, symbol: 'XAUUSDc', side: 'BUY', entry: 0, stopLoss: null, takeProfit: null, exit: null, volume: 0.01,
    openedAt: now - 3600e3, closedAt: now, result: null, currency, strategy: '', comment: '', screenshots: [] };
}

export function Screenshot({ name, onDelete }: { name: string; onDelete?: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    client.journal.screenshot(name).then((s) => { url = URL.createObjectURL(new Blob([s.data.slice().buffer as ArrayBuffer], { type: s.mime })); setSrc(url); }).catch(() => setErr(true));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [name]);
  return (
    <div className="group relative h-20 w-32 overflow-hidden rounded border border-ink-600 bg-ink-850">
      {src ? <img src={src} alt="capture du graphique" className="h-full w-full object-cover" />
        : <div className="grid h-full place-items-center text-[10px] text-fg-dim">{err ? 'introuvable' : '…'}</div>}
      {onDelete && <button onClick={onDelete} title="Retirer" className="absolute right-1 top-1 hidden rounded bg-black/70 p-0.5 group-hover:block"><Icon name="close" size={14} /></button>}
    </div>
  );
}

export function TradeEditor({ initial, strategies, onDone }: { initial: Trade; strategies: string[]; onDone: () => void }) {
  const [profile] = useProfile();
  const toast = useToast();
  const [t, setT] = useState<Trade>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => setT(initial), [initial]);
  const set = <K extends keyof Trade>(k: K, v: Trade[K]) => setT((x) => ({ ...x, [k]: v }));
  const vpp = valuePerPoint(t.symbol, profile);
  const computed = t.exit && t.entry && vpp !== null ? tradeResult(t.side, t.entry, t.exit, t.volume, vpp) : null;

  const submit = async () => {
    const e: string[] = [];
    if (!(t.entry > 0)) e.push('Prix d’entrée requis.');
    if (!(t.volume > 0)) e.push('Volume requis.');
    if (t.closedAt !== null && t.closedAt < t.openedAt) e.push('La clôture est antérieure à l’ouverture.');
    if (t.closedAt !== null && t.result === null) e.push('Trade clôturé : renseignez le résultat (ou utilisez « calculer »).');
    setErrors(e);
    if (e.length) return;
    try {
      await client.journal.save(t);
      toast({ tone: 'success', title: 'Trade enregistré', body: `${t.side} ${t.symbol}` });
      onDone();
    } catch (err) { setErrors([String((err as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')]); }
  };
  const addShot = async () => {
    try { const n = await client.journal.addScreenshot(); if (n) set('screenshots', [...t.screenshots, n]); }
    catch (err) { toast({ tone: 'error', title: 'Capture refusée', body: String((err as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }); }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Actif</span>
          <input list="td-instruments" value={t.symbol} onChange={(e) => set('symbol', e.target.value.toUpperCase().replace(/[^A-Z0-9._=^-]/g, ''))}
            className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-3 text-[13px] font-medium outline-none focus:border-accent" />
          <datalist id="td-instruments">{BUILTIN_INSTRUMENTS.map((i) => <option key={i.symbol} value={i.symbol} />)}</datalist>
        </label>
        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Sens</span>
          <div className="grid h-10 grid-cols-2 gap-1 rounded-md bg-ink-850 p-1">
            {(['BUY', 'SELL'] as Side[]).map((s) => (
              <button key={s} onClick={() => set('side', s)} className={cx('rounded px-3 text-[12px] font-bold', t.side === s ? (s === 'BUY' ? 'bg-up text-ink-950' : 'bg-down text-white') : 'text-fg-muted')}>{s}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        <NumberField label="Entrée" value={t.entry || null} onChange={(v) => set('entry', v ?? 0)} />
        <NumberField label="Stop Loss" value={t.stopLoss} onChange={(v) => set('stopLoss', v)} />
        <NumberField label="Take Profit" value={t.takeProfit} onChange={(v) => set('takeProfit', v)} />
        <NumberField label="Sortie" value={t.exit} onChange={(v) => set('exit', v)} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <NumberField label="Volume (lots)" value={t.volume} onChange={(v) => set('volume', v ?? 0)} step={0.01} />
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Ouverture</span>
          <input type="datetime-local" value={toLocal(t.openedAt)} onChange={(e) => e.target.value && set('openedAt', new Date(e.target.value).getTime())}
            className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none [color-scheme:dark] focus:border-accent" />
        </label>
        <label className="block">
          <span className="mb-1 flex justify-between text-[11px] font-medium uppercase tracking-wider text-fg-dim">Clôture
            <button className="normal-case tracking-normal text-accent" onClick={() => set('closedAt', t.closedAt === null ? Date.now() : null)}>{t.closedAt === null ? 'clôturer' : 'encore ouvert'}</button>
          </span>
          {t.closedAt !== null
            ? <input type="datetime-local" value={toLocal(t.closedAt)} onChange={(e) => e.target.value && set('closedAt', new Date(e.target.value).getTime())}
              className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none [color-scheme:dark] focus:border-accent" />
            : <div className="grid h-10 place-items-center rounded-md border border-dashed border-ink-600 text-[12px] text-fg-dim">trade encore ouvert</div>}
        </label>
      </div>
      <NumberField label={`Résultat net (${profile.currency})`} value={t.result} onChange={(v) => set('result', v)} suffix={profile.currency}
        hint={<>{profile.currency === 'USC' && t.result !== null && `${uscToUsd(t.result)} · `}
          {computed !== null ? <button className="text-accent hover:underline" onClick={() => set('result', Number(computed.toFixed(2)))}>calculer depuis les prix : {fmtMoney(computed, profile.currency)} (hors frais)</button>
            : 'Saisissez le résultat du relevé MT5 (frais et swap compris) ou renseignez la sortie pour le calculer.'}</>} />
      <div className="grid grid-cols-[200px_1fr] gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Stratégie</span>
          <input list="td-strategies" value={t.strategy} maxLength={60} onChange={(e) => set('strategy', e.target.value)} placeholder="Ex. : Order block H1"
            className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-3 text-[12px] outline-none focus:border-accent" />
          <datalist id="td-strategies">{strategies.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Commentaire</span>
          <textarea value={t.comment} maxLength={4000} onChange={(e) => set('comment', e.target.value)} rows={2} placeholder="Contexte, émotions, erreurs, ce que j’ai appris…"
            className="w-full resize-y rounded-md border border-ink-600 bg-ink-850 px-3 py-2 text-[12px] outline-none focus:border-accent" />
        </label>
      </div>
      <div>
        <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Captures du graphique (avant / après)</span>
        <div className="flex flex-wrap gap-2">
          {t.screenshots.map((s) => <Screenshot key={s} name={s} onDelete={() => set('screenshots', t.screenshots.filter((x) => x !== s))} />)}
          {t.screenshots.length < 10 && (
            <button onClick={() => void addShot()} className="grid h-20 w-32 place-items-center rounded border border-dashed border-ink-600 text-[11px] text-fg-dim hover:border-accent hover:text-fg">
              <span className="flex flex-col items-center gap-1"><Icon name="add_photo_alternate" />Ajouter</span>
            </button>
          )}
        </div>
      </div>
      {errors.map((e) => <div key={e} className="flex gap-2 rounded-md border border-down/40 bg-down-soft p-2 text-[12px]"><Icon name="error" size={16} className="text-down" />{e}</div>)}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Annuler</Button>
        <Button variant="primary" icon="save" onClick={() => void submit()}>Enregistrer</Button>
      </div>
    </div>
  );
}
