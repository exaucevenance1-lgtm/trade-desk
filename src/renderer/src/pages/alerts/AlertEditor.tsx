/** Formulaire de création / modification d'une alerte de prix. */
import { describeAlert, distancePct, validateAlert, type AlertKind, type NotifyMode, type PriceAlert } from '@core/alerts';
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../components/overlays';
import { Button, cx, Icon, NatureBadge, NumberField } from '../../components/ui';
import { useAlerts } from '../../data/alerts';
import { useStore } from '../../data/store';
import { fmtPct, fmtPrice } from '../../lib/format';
import { playSound } from '../../lib/sounds';

const KINDS: { id: AlertKind; label: string; icon: string; hint: string }[] = [
  { id: 'touch', label: 'Atteint', icon: 'my_location', hint: 'Le prix touche ou traverse le niveau, dans un sens ou dans l’autre.' },
  { id: 'above', label: 'Au-dessus', icon: 'north_east', hint: 'Le prix passe au-dessus du niveau (cassure haussière).' },
  { id: 'below', label: 'En dessous', icon: 'south_east', hint: 'Le prix passe sous le niveau (cassure baissière).' },
  { id: 'zone', label: 'Zone', icon: 'select_all', hint: 'Le prix revient à l’intérieur de la zone après en être sorti.' },
  { id: 'change', label: 'Variation %', icon: 'percent', hint: 'La variation depuis la clôture précédente dépasse le seuil.' },
  { id: 'volatility', label: 'Volatilité', icon: 'electric_bolt', hint: 'L’amplitude (plus haut − plus bas) sur la fenêtre dépasse le seuil.' },
];

export function emptyAlert(symbol: string): PriceAlert {
  return {
    id: `al-${Date.now().toString(36)}`, symbol, kind: 'touch', sound: 'carillon', notify: ['windows', 'sound', 'app'],
    expiresAt: null, repeat: 'once', cooldownMin: 5, active: true, createdAt: 0, lastTriggeredAt: null, triggerCount: 0,
    direction: 'both', pct: 1, windowMin: 15,
  };
}

const toLocalInput = (ms: number) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); };

export function AlertEditor({ draft, onDone, compact }: { draft: Partial<PriceAlert>; onDone?: () => void; compact?: boolean }) {
  const { symbols, quotes } = useStore();
  const { save, soundList, importSound } = useAlerts();
  const toast = useToast();
  const [a, setA] = useState<PriceAlert>(() => ({ ...emptyAlert(draft.symbol ?? 'XAUUSD'), ...draft }));
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => { setA({ ...emptyAlert(draft.symbol ?? 'XAUUSD'), ...draft }); setErrors([]); }, [draft]);
  const set = <K extends keyof PriceAlert>(k: K, v: PriceAlert[K]) => setA((x) => ({ ...x, [k]: v }));

  const info = symbols.find((s) => s.symbol === a.symbol);
  const q = quotes[a.symbol];
  const digits = info?.digits ?? 2;
  const editing = draft.createdAt !== undefined && draft.createdAt > 0;
  const dist = q ? distancePct(a, q.last) : null;
  const kind = KINDS.find((k) => k.id === a.kind)!;

  const warning = useMemo(() => {
    if (!q) return null;
    if (a.kind === 'above' && a.level && q.last > a.level) return 'Le prix est déjà au-dessus : l’alerte attendra qu’il repasse sous le niveau puis le franchisse à nouveau.';
    if (a.kind === 'below' && a.level && q.last < a.level) return 'Le prix est déjà en dessous : l’alerte attendra un nouveau passage sous le niveau.';
    if (a.kind === 'zone' && a.low && a.high && q.last >= a.low && q.last <= a.high) return 'Le prix est déjà dans la zone : l’alerte se déclenchera à son prochain retour.';
    return null;
  }, [a, q]);

  const submit = async () => {
    const clean: PriceAlert = { ...a, notify: a.notify.length ? a.notify : ['app'] };
    const err = validateAlert(clean);
    setErrors(err);
    if (err.length) return;
    try {
      await save(clean);
      toast({ tone: 'success', title: editing ? 'Alerte modifiée' : 'Alerte créée', body: describeAlert(clean, (n) => fmtPrice(n, digits)) });
      onDone?.();
      if (!editing && !onDone) setA(emptyAlert(a.symbol));
    } catch (e) {
      setErrors([String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')]);
    }
  };
  const toggleNotify = (n: NotifyMode) => set('notify', a.notify.includes(n) ? a.notify.filter((x) => x !== n) : [...a.notify, n]);
  const priceStep = digits >= 4 ? 10 ** -(digits - 1) : 0.1;

  return (
    <div className={cx('flex flex-col gap-3', compact && 'p-4')}>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Actif</span>
          <select value={a.symbol} onChange={(e) => set('symbol', e.target.value)}
            className="h-10 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] font-medium outline-none focus:border-accent">
            {symbols.map((s) => <option key={s.symbol} value={s.symbol} disabled={!s.available}>{s.symbol} — {s.name}</option>)}
          </select>
        </label>
        <div className="h-10 rounded-md border border-ink-700 bg-ink-850 px-3 text-right">
          <div className="text-[10px] text-fg-dim">Prix actuel</div>
          <div className="num flex items-center gap-1.5 text-[13px]">{fmtPrice(q?.last, digits)}{q && <NatureBadge nature={q.nature} />}</div>
        </div>
      </div>

      <div>
        <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Condition</span>
        <div className="grid grid-cols-3 gap-1.5">
          {KINDS.map((k) => (
            <button key={k.id} onClick={() => set('kind', k.id)} title={k.hint}
              className={cx('flex h-9 items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors',
                a.kind === k.id ? 'border-accent bg-accent-soft text-fg' : 'border-ink-600 bg-ink-850 text-fg-muted hover:border-ink-500')}>
              <Icon name={k.icon} size={16} />{k.label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-fg-dim">{kind.hint}</p>
      </div>

      {(a.kind === 'touch' || a.kind === 'above' || a.kind === 'below') && (
        <NumberField label="Prix déclencheur" value={a.level ?? null} onChange={(v) => set('level', v ?? undefined)} step={priceStep}
          action={q && <button className="normal-case tracking-normal text-accent hover:underline" onClick={() => set('level', Number(q.last.toFixed(digits)))}>prix actuel</button>}
          hint={dist !== null && a.level ? `À ${fmtPct(dist)} du prix actuel` : undefined} />
      )}
      {a.kind === 'zone' && (
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Borne basse" value={a.low ?? null} onChange={(v) => set('low', v ?? undefined)} step={priceStep} />
          <NumberField label="Borne haute" value={a.high ?? null} onChange={(v) => set('high', v ?? undefined)} step={priceStep} />
        </div>
      )}
      {a.kind === 'change' && (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <NumberField label="Variation journalière" value={a.pct ?? null} onChange={(v) => set('pct', v ?? undefined)} suffix="%" step={0.1} />
          <div className="flex h-10 rounded-md border border-ink-600 bg-ink-850 p-0.5">
            {([['up', 'Hausse'], ['down', 'Baisse'], ['both', 'Les deux']] as const).map(([d, l]) => (
              <button key={d} onClick={() => set('direction', d)} className={cx('rounded px-2 text-[11px]', a.direction === d ? 'bg-ink-600 text-fg' : 'text-fg-muted')}>{l}</button>
            ))}
          </div>
        </div>
      )}
      {a.kind === 'volatility' && (
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Amplitude minimale" value={a.pct ?? null} onChange={(v) => set('pct', v ?? undefined)} suffix="%" step={0.1} />
          <NumberField label="Sur une fenêtre de" value={a.windowMin ?? null} onChange={(v) => set('windowMin', v ?? undefined)} suffix="min" step={1} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Son</span>
          <span className="flex gap-1">
            <select value={a.sound} onChange={(e) => set('sound', e.target.value)} className="h-9 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none focus:border-accent">
              {soundList.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <button title="Écouter" onClick={() => void playSound(a.sound)} className="grid h-9 w-9 place-items-center rounded-md border border-ink-600 bg-ink-850 text-fg-muted hover:text-fg">
              <Icon name="play_arrow" />
            </button>
            <button title="Importer un son (MP3, WAV, OGG…)" onClick={() => void importSound().then((id) => id && set('sound', id))}
              className="grid h-9 w-9 place-items-center rounded-md border border-ink-600 bg-ink-850 text-fg-muted hover:text-fg">
              <Icon name="upload_file" />
            </button>
          </span>
        </label>
        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Notification</span>
          <div className="flex h-7 items-center gap-4 whitespace-nowrap text-[12px]">
            {([['windows', 'Windows'], ['sound', 'Son'], ['app', 'Bandeau']] as const).map(([n, l]) => (
              <label key={n} className="flex items-center gap-1 text-fg-muted">
                <input type="checkbox" checked={a.notify.includes(n)} onChange={() => toggleNotify(n)} className="accent-[var(--color-accent)]" />{l}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Expiration</span>
          <span className="flex gap-1">
            <input type="datetime-local" value={a.expiresAt ? toLocalInput(a.expiresAt) : ''}
              onChange={(e) => set('expiresAt', e.target.value ? new Date(e.target.value).getTime() : null)}
              className="h-9 min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none [color-scheme:dark] focus:border-accent" />
            {a.expiresAt && <button title="Sans expiration" onClick={() => set('expiresAt', null)} className="px-1 text-fg-dim hover:text-fg"><Icon name="close" size={16} /></button>}
          </span>
          {!a.expiresAt && <span className="mt-1 block text-[11px] text-fg-dim">Sans expiration</span>}
        </label>
        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Répétition</span>
          <div className="flex h-9 items-center gap-2">
            <div className="flex h-9 rounded-md border border-ink-600 bg-ink-850 p-0.5">
              {([['once', 'Une fois'], ['repeat', 'Répéter']] as const).map(([r, l]) => (
                <button key={r} onClick={() => set('repeat', r)} className={cx('rounded px-2 text-[11px]', a.repeat === r ? 'bg-ink-600 text-fg' : 'text-fg-muted')}>{l}</button>
              ))}
            </div>
            {a.repeat === 'repeat' && (
              <label className="flex items-center gap-1 text-[11px] text-fg-muted">toutes les
                <input type="number" min={0} value={a.cooldownMin} onChange={(e) => set('cooldownMin', Math.max(0, Number(e.target.value)))}
                  className="num h-7 w-12 rounded border border-ink-600 bg-ink-850 px-1 text-center outline-none" /> min
              </label>
            )}
          </div>
        </div>
      </div>

      <label className="block">
        <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-fg-dim">Note (facultatif)</span>
        <input value={a.note ?? ''} maxLength={200} onChange={(e) => set('note', e.target.value || undefined)} placeholder="Ex. : retour sur l’order block H1"
          className="h-9 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none placeholder:text-fg-dim focus:border-accent" />
      </label>

      {warning && <div className="flex gap-2 rounded-md border border-warn/30 bg-warn-soft p-2.5 text-[12px] text-fg"><Icon name="info" size={17} className="text-warn" />{warning}</div>}
      {errors.map((e) => <div key={e} className="flex gap-2 rounded-md border border-down/40 bg-down-soft p-2.5 text-[12px] text-fg"><Icon name="error" size={17} className="text-down" />{e}</div>)}

      <div className="flex items-center gap-2">
        <span className="flex-1 truncate text-[12px] text-fg-muted">{a.level || a.low || a.pct ? describeAlert(a, (n) => fmtPrice(n, digits)) : '—'}</span>
        {onDone && <Button variant="ghost" onClick={onDone}>Annuler</Button>}
        <Button variant="primary" icon={editing ? 'save' : 'add_alert'} onClick={() => void submit()}>{editing ? 'Enregistrer' : 'Créer l’alerte'}</Button>
      </div>
      {info?.nature === 'DIFFÉRÉ' && <p className="text-[11px] text-warn">Source différée ({info.source}) : l’alerte se déclenchera avec le retard de cette source.</p>}
      {info?.nature === 'DÉMO' && <p className="text-[11px] text-[#c084fc]">Mode démonstration : l’alerte réagira aux prix générés, pas aux cours réels.</p>}
    </div>
  );
}
