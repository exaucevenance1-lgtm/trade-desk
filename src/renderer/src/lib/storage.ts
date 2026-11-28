/**
 * Persistance locale provisoire (localStorage) pour les réglages d'interface.
 * Étape 5 : migration vers SQLite dans le processus principal (journal, alertes, profils, sauvegarde).
 */
import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'tradedesk:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? { ...(fallback as object), ...JSON.parse(raw) } as T : fallback;
  } catch {
    return fallback;
  }
}

function loadExact<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const listeners = new Map<string, Set<(v: unknown) => void>>();

/** État persistant partagé entre composants (même clé = même valeur partout). */
export function usePersistent<T>(key: string, fallback: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() =>
    typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback) ? load(key, fallback) : loadExact(key, fallback));
  useEffect(() => {
    const set = listeners.get(key) ?? new Set();
    const l = (v: unknown) => setValue(v as T);
    set.add(l);
    listeners.set(key, set);
    return () => { set.delete(l); };
  }, [key]);
  const update = useCallback((v: T | ((p: T) => T)) => {
    setValue((prev) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
      try { localStorage.setItem(PREFIX + key, JSON.stringify(next)); } catch { /* quota : ignoré */ }
      listeners.get(key)?.forEach((l) => l !== undefined && queueMicrotask(() => l(next)));
      return next;
    });
  }, [key]);
  return [value, update];
}
