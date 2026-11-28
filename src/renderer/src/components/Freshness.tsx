/** Ancienneté du dernier prix : signale un marché fermé ou un flux arrêté (jamais présenté comme « en direct »). */
import type { Quote } from '@core/feed';
import { fmtAge } from '../layout/StatusBar';
import { useNow } from '../lib/useNow';
import { cx, Icon } from './ui';

export function Freshness({ q, className, thresholdMs = 120000 }: { q: Quote | undefined; className?: string; thresholdMs?: number }) {
  const now = useNow();
  if (!q) return null;
  const age = now - q.time;
  if (age < thresholdMs) return null;
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-warn-soft px-1.5 py-0.5 text-[10px] font-medium text-warn', className)}
      title={`Dernier prix reçu de la source à ${new Date(q.time).toLocaleString('fr-FR')} — marché probablement fermé`}>
      <Icon name="schedule" size={12} />il y a {fmtAge(age)}
    </span>
  );
}
