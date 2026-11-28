/** Composants de base réutilisables : icônes, badges, panneaux, boutons, champs, segments. */
import type { DataNature } from '@core/feed';
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Icon({ name, fill, className, size }: { name: string; fill?: boolean; className?: string; size?: number }) {
  return (
    <span className={cx('material-symbols-rounded select-none', fill && 'icon-fill', className)} style={size ? { fontSize: size } : undefined}
      aria-hidden>
      {name}
    </span>
  );
}

const NATURE_STYLE: Record<DataNature, string> = {
  'TEMPS RÉEL': 'bg-up-soft text-up',
  'DIFFÉRÉ': 'bg-warn-soft text-warn',
  'HISTORIQUE': 'bg-accent-soft text-accent',
  'INDICATIF': 'bg-warn-soft text-warn',
  'DÉMO': 'bg-[#a855f722] text-[#c084fc]',
};
export function NatureBadge({ nature, className }: { nature: DataNature | string; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium tracking-wider',
      NATURE_STYLE[nature as DataNature] ?? 'bg-ink-700 text-fg-muted', className)}
      title={nature === 'DÉMO' ? 'Prix générés pour la démonstration — ce ne sont PAS des cours réels' : `Données : ${nature}`}>
      {nature === 'TEMPS RÉEL' && <span className="h-1.5 w-1.5 rounded-full bg-up" />}
      {nature}
    </span>
  );
}

export function Panel({ title, icon, actions, children, className, bodyClass }: {
  title?: ReactNode; icon?: string; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={cx('flex min-h-0 flex-col rounded-lg border border-ink-700/80 bg-ink-900', className)}>
      {title && (
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-ink-700/60 px-3">
          {icon && <Icon name={icon} className="text-fg-dim" size={18} />}
          <h2 className="text-[12px] font-medium uppercase tracking-[0.08em] text-fg-muted">{title}</h2>
          <div className="ml-auto flex items-center gap-1">{actions}</div>
        </header>
      )}
      <div className={cx('min-h-0 flex-1', bodyClass)}>{children}</div>
    </section>
  );
}

type BtnVariant = 'primary' | 'ghost' | 'subtle' | 'buy' | 'sell' | 'danger';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-accent text-white hover:brightness-110',
  ghost: 'text-fg-muted hover:bg-ink-700 hover:text-fg',
  subtle: 'bg-ink-800 text-fg border border-ink-600 hover:bg-ink-700',
  buy: 'bg-up text-ink-950 hover:brightness-110',
  sell: 'bg-down text-white hover:brightness-110',
  danger: 'text-down hover:bg-down-soft',
};
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant; icon?: string; size?: 'sm' | 'md';
}>(function Button({ variant = 'subtle', icon, size = 'md', className, children, ...rest }, ref) {
  return (
    <button ref={ref} {...rest}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-[background,filter,color] duration-150',
        'disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent',
        size === 'sm' ? 'h-7 px-2 text-[12px]' : 'h-9 px-3 text-[13px]', BTN[variant], className)}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children}
    </button>
  );
});

export function IconButton({ icon, title, onClick, active, className }: {
  icon: string; title: string; onClick?: () => void; active?: boolean; className?: string;
}) {
  return (
    <button title={title} aria-label={title} onClick={onClick}
      className={cx('grid h-7 w-7 place-items-center rounded-md transition-colors',
        active ? 'bg-accent-soft text-accent' : 'text-fg-dim hover:bg-ink-700 hover:text-fg', className)}>
      <Icon name={icon} size={18} fill={active} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md', className }: {
  value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: 'sm' | 'md'; className?: string;
}) {
  return (
    <div className={cx('inline-flex rounded-md border border-ink-600 bg-ink-850 p-0.5', className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} title={o.title} onClick={() => onChange(o.value)}
          className={cx('rounded px-2.5 font-medium transition-colors', size === 'sm' ? 'h-6 text-[11px]' : 'h-7 text-[12px]',
            o.value === value ? 'bg-ink-600 text-fg' : 'text-fg-muted hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-ink-600 bg-ink-800 px-1.5 py-px font-mono text-[10px] text-fg-muted">{children}</kbd>;
}

export function Flag({ code, className }: { code: string; className?: string }) {
  return <span className={cx(`fi fi-${code.toLowerCase()} rounded-[2px] shadow-[0_0_0_1px_#ffffff14]`, className)} />;
}

/** Champ numérique : saisie libre (virgule ou point), valeur `null` si vide ou invalide. */
export function NumberField({ label, value, onChange, suffix, hint, error, step, autoFocus, action, id }: {
  label: string; value: number | null; onChange: (v: number | null) => void; suffix?: ReactNode; hint?: ReactNode;
  error?: boolean; step?: number; autoFocus?: boolean; action?: ReactNode; id?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-fg-dim">
        {label}{action}
      </span>
      <span className={cx('flex h-10 items-center rounded-md border bg-ink-850 pr-2 transition-colors focus-within:border-accent',
        error ? 'border-down/70' : 'border-ink-600')}>
        <NumInput id={id} value={value} onChange={onChange} step={step} autoFocus={autoFocus}
          className="num h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] text-fg outline-none placeholder:text-fg-dim" />
        {suffix && <span className="shrink-0 text-[12px] text-fg-dim">{suffix}</span>}
      </span>
      {hint && <span className="mt-1 block text-[11px] text-fg-dim">{hint}</span>}
    </label>
  );
}

export function NumInput({ value, onChange, step, className, autoFocus, id }: {
  value: number | null; onChange: (v: number | null) => void; step?: number; className?: string; autoFocus?: boolean; id?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    const parsed = parseNum(text);
    if (parsed !== value) setText(value === null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input id={id} inputMode="decimal" autoFocus={autoFocus} value={text} placeholder="—" className={className}
      onChange={(e) => { setText(e.target.value); onChange(parseNum(e.target.value)); }}
      onKeyDown={(e) => {
        if (!step || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        const dec = (String(step).split('.')[1] ?? '').length;
        const next = Number(((value ?? 0) + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)).toFixed(dec));
        setText(String(next)); onChange(next);
      }} />
  );
}

export function parseNum(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(',', '.');
  if (t === '' || t === '-' || t === '.') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
