import type { ReactNode } from 'react';
import { Icon } from '../components/ui';

export function PageHeader({ icon, title, subtitle, right }: { icon: string; title: string; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <div className="grid h-9 w-9 place-items-center rounded-lg border border-ink-700 bg-ink-850">
        <Icon name={icon} className="text-accent" />
      </div>
      <div>
        <h1 className="text-[17px] font-medium leading-tight">{title}</h1>
        {subtitle && <p className="text-[12px] text-fg-dim">{subtitle}</p>}
      </div>
      <div className="ml-auto">{right}</div>
    </div>
  );
}
