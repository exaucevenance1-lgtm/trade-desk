/** État des alertes côté interface + réception des déclenchements (son + notification visuelle). */
import type { PriceAlert } from '@core/alerts';
import type { SessionRule } from '@core/sessionAlerts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useToast } from '../components/overlays';
import { forgetSound, playSound, SOUNDS } from '../lib/sounds';
import { client, type AlertEvent, type AppSettings } from './client';

interface AlertsCtx {
  alerts: PriceAlert[];
  events: AlertEvent[];
  rules: SessionRule[];
  settings: AppSettings | null;
  refresh: () => Promise<void>;
  save: (a: PriceAlert) => Promise<PriceAlert>;
  setActive: (id: string, active: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clearEvents: () => Promise<void>;
  saveRule: (r: SessionRule) => Promise<void>;
  setSettings: (s: Partial<AppSettings>) => Promise<string | null>;
  /** Sons intégrés + sons personnels importés. */
  soundList: { id: string; label: string; custom: boolean }[];
  /** Importe un fichier audio ; renvoie l'identifiant du son, ou null si annulé. */
  importSound: () => Promise<string | null>;
  removeSound: (id: string) => Promise<void>;
  /** Ouvre l'éditeur (fenêtre modale) avec un brouillon. */
  editor: Partial<PriceAlert> | null;
  openEditor: (draft: Partial<PriceAlert>) => void;
  closeEditor: () => void;
}

const Ctx = createContext<AlertsCtx | null>(null);

export function AlertsProvider({ children }: { children: ReactNode }) {
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [rules, setRules] = useState<SessionRule[]>([]);
  const [settings, setSettingsState] = useState<AppSettings | null>(null);
  const [editor, setEditor] = useState<Partial<PriceAlert> | null>(null);
  const [custom, setCustom] = useState<{ id: string; label: string }[]>([]);
  const refreshSounds = useCallback(async () => setCustom(await client.sounds.list()), []);
  const toast = useToast();

  const refresh = useCallback(async () => {
    const [a, e, r] = await Promise.all([client.alerts.list(), client.alerts.events(300), client.alerts.rules()]);
    setAlerts(a); setEvents(e); setRules(r);
  }, []);

  useEffect(() => {
    void refresh();
    void client.settings.get().then(setSettingsState);
    void refreshSounds();
    const off1 = client.alerts.onChanged(() => void refresh());
    const off2 = client.alerts.onNotify((n) => {
      if (n.sound) void playSound(n.sound);
      if (n.app) toast({ tone: 'warning', title: n.title, body: n.body });
    });
    return () => { off1(); off2(); };
  }, [refresh, refreshSounds, toast]);

  const value = useMemo<AlertsCtx>(() => ({
    alerts, events, rules, settings, refresh,
    save: async (a) => { const r = await client.alerts.save(a); await refresh(); return r; },
    setActive: async (id, active) => { await client.alerts.setActive(id, active); await refresh(); },
    remove: async (id) => { await client.alerts.remove(id); await refresh(); },
    clearEvents: async () => { await client.alerts.clearEvents(); await refresh(); },
    saveRule: async (r) => { await client.alerts.saveRule(r); await refresh(); },
    setSettings: async (s) => {
      const r = await client.settings.set(s);
      setSettingsState(r.settings);
      return r.loginItem.applied ? null : (r.loginItem.reason ?? null);
    },
    editor, openEditor: setEditor, closeEditor: () => setEditor(null),
    soundList: [
      ...SOUNDS.filter((s) => s.id !== 'aucun').map((s) => ({ ...s, custom: false })),
      ...custom.map((s) => ({ id: s.id, label: `★ ${s.label}`, custom: true })),
      { id: 'aucun', label: 'Aucun son', custom: false },
    ],
    importSound: async () => {
      try {
        const s = await client.sounds.import();
        if (!s) return null;
        forgetSound(s.id);
        await refreshSounds();
        toast({ tone: 'success', title: 'Son importé', body: `« ${s.label} » est disponible pour toutes les alertes.` });
        return s.id;
      } catch (e) {
        toast({ tone: 'error', title: 'Import impossible', body: String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
        return null;
      }
    },
    removeSound: async (id) => { await client.sounds.remove(id); forgetSound(id); await refreshSounds(); },
  }), [alerts, events, rules, settings, refresh, editor, custom, refreshSounds, toast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAlerts() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AlertsProvider manquant');
  return c;
}
