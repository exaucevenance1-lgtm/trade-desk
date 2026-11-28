import { useEffect, useState } from 'react';

/** Horloge partagée : une seule minuterie pour tous les comptes à rebours. */
const subs = new Set<(t: number) => void>();
let timer: ReturnType<typeof setInterval> | null = null;
export function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    subs.add(setNow);
    if (!timer) timer = setInterval(() => { const t = Date.now(); subs.forEach((s) => s(t)); }, 1000);
    return () => { subs.delete(setNow); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
  }, []);
  return now;
}
