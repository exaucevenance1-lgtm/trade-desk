/**
 * Accès aux données côté interface.
 * - Dans Electron : passe par le pont `window.tradeDesk` (processus principal : flux, alertes, base SQLite).
 * - Dans un navigateur (aperçu de développement) : flux DÉMO local et alertes en mémoire, signalés comme tels.
 */
import { afterFire, canFire, evaluate, newState, validateAlert, type EvalState, type PriceAlert } from '@core/alerts';
import type { Candle, Quote, Timeframe } from '@core/feed';
import { DemoFeed } from '@core/feeds/demo';
import type { SessionRule } from '@core/sessionAlerts';
import type { EventRule } from '@core/calendar';
import type { Trade } from '@core/journal';
import type { TrackedPosition } from '../../../main/db/database';
import type { CalendarStatus } from '../../../main/calendar-service';
import { defaultSessionRules, type Notification } from '../../../main/alerts-service';
import type { AlertEvent } from '../../../main/db/database';
import type { FeedMode, FeedStatus, FeedSymbol } from '../../../main/feeds/manager';
import type { AppSettings } from '../../../main/ipc';
import type { TradeDeskApi } from '../../../preload';

declare global {
  interface Window { tradeDesk?: TradeDeskApi }
}
export type { AlertEvent, AppSettings, CalendarStatus, FeedMode, FeedStatus, FeedSymbol, Notification, TrackedPosition };

export type DataClient = Omit<TradeDeskApi, 'info'> & {
  mode: 'electron' | 'navigateur';
  info(): Promise<{ version: string; packaged: boolean }>;
};

function browserClient(): DataClient {
  const feed = new DemoFeed();
  const quoteL = new Set<(q: Quote) => void>();
  const changedL = new Set<(t: string) => void>();
  const notifyL = new Set<(n: Notification) => void>();
  let unsub: (() => void) | null = null;
  let alerts: PriceAlert[] = [];
  const states = new Map<string, EvalState>();
  const events: AlertEvent[] = [];
  let rules: SessionRule[] = defaultSessionRules();
  let settings: AppSettings = { closeToTray: true, startWithWindows: false, trayHintShown: false };
  const status: FeedStatus = { mode: 'démo', providers: [] };
  let trades: Trade[] = [];
  let positions: TrackedPosition[] = [];
  let eventRules: EventRule[] = [];
  const jl = new Set<() => void>(), pl = new Set<() => void>();
  const customSounds = new Map<string, { label: string; data: Uint8Array }>();
  const pickFile = () => new Promise<File | null>((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.mp3,.wav,.ogg,.m4a,.aac,.flac,audio/*';
    i.onchange = () => res(i.files?.[0] ?? null);
    i.click();
  });
  const changed = (t: string) => changedL.forEach((l) => l(t));

  // évaluation des alertes dans l'aperçu navigateur (même moteur que le processus principal)
  const onQuote = (q: Quote) => {
    quoteL.forEach((l) => l(q));
    for (const a of alerts) {
      if (a.symbol !== q.symbol || !a.active) continue;
      const st = states.get(a.id) ?? newState();
      states.set(a.id, st);
      const t = evaluate(a, st, q);
      if (!t || !canFire(a, Date.now())) continue;
      alerts = alerts.map((x) => (x.id === a.id ? afterFire(a, Date.now()) : x));
      events.unshift({ id: events.length + 1, ...t, target: t.target, observed: t.observed });
      notifyL.forEach((l) => l({ title: `Alerte ${a.symbol}`, body: t.message, sound: a.notify.includes('sound') ? a.sound : null, windows: false, app: true, symbol: a.symbol }));
      changed('fired');
    }
  };
  const resubscribe = () => { unsub?.(); unsub = feed.subscribe(feed.listSymbols().map((s) => s.symbol), onQuote); };

  return {
    mode: 'navigateur',
    info: async () => ({ version: 'aperçu', packaged: false }),
    symbols: async () => feed.listSymbols().map((s) => ({ ...s, source: feed.name, nature: 'DÉMO', available: true })),
    status: async () => status,
    setMode: async () => status,
    history: (s, tf: Timeframe, n): Promise<Candle[]> => feed.getHistory(s, tf, n),
    subscribe: async (symbols) => { resubscribe(); return symbols.length; },
    onQuote: (cb) => { quoteL.add(cb); return () => { quoteL.delete(cb); }; },
    onStatus: () => () => {},
    onSymbolsChanged: () => () => {},
    alerts: {
      list: async () => alerts,
      save: async (a) => {
        const err = validateAlert(a);
        if (err.length) throw new Error(err.join(' '));
        const ex = alerts.find((x) => x.id === a.id);
        const next = { ...a, createdAt: ex?.createdAt ?? Date.now(), lastTriggeredAt: ex?.lastTriggeredAt ?? null, triggerCount: ex?.triggerCount ?? 0 };
        alerts = ex ? alerts.map((x) => (x.id === a.id ? next : x)) : [...alerts, next];
        states.delete(a.id);
        changed('alerts');
        return next;
      },
      setActive: async (id, active) => { alerts = alerts.map((x) => (x.id === id ? { ...x, active, triggerCount: active ? 0 : x.triggerCount } : x)); changed('alerts'); },
      remove: async (id) => { alerts = alerts.filter((x) => x.id !== id); changed('alerts'); },
      events: async () => events,
      clearEvents: async () => { events.length = 0; changed('alerts'); },
      rules: async () => rules,
      saveRule: async (r) => { rules = rules.some((x) => x.id === r.id) ? rules.map((x) => (x.id === r.id ? r : x)) : [...rules, r]; changed('rules'); return r; },
      onChanged: (cb) => { changedL.add(cb); return () => { changedL.delete(cb); }; },
      onNotify: (cb) => { notifyL.add(cb); return () => { notifyL.delete(cb); }; },
    },
    sounds: {
      list: async () => [...customSounds].map(([id, s]) => ({ id, label: s.label, bytes: s.data.byteLength })),
      import: async () => {
        const f = await pickFile();
        if (!f) return null;
        if (f.size > 3 * 1024 * 1024) throw new Error('Fichier trop lourd : 3 Mo au maximum pour un son d’alerte.');
        const label = f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 40) || 'son';
        const id = `perso:${label}.${f.name.split('.').pop()?.toLowerCase()}`;
        customSounds.set(id, { label, data: new Uint8Array(await f.arrayBuffer()) });
        return { id, label, bytes: f.size };
      },
      read: async (id) => { const s = customSounds.get(id); if (!s) throw new Error('son introuvable'); return s.data; },
      remove: async (id) => { customSounds.delete(id); },
    },
    calendar: {
      events: async () => [],
      status: async (): Promise<CalendarStatus> => ({ lastFetch: null, lastAttempt: null, nextAllowed: 0, error: 'Aperçu navigateur : le calendrier est téléchargé par l’application Windows.', source: 'ForexFactory', coverage: '' }),
      refresh: async () => 'Aperçu navigateur : indisponible.',
      rules: async () => eventRules,
      saveRule: async (r) => { eventRules = eventRules.some((x) => x.id === r.id) ? eventRules.map((x) => (x.id === r.id ? r : x)) : [...eventRules, r]; return r; },
      deleteRule: async (id) => { eventRules = eventRules.filter((r) => r.id !== id); },
      onChanged: () => () => {},
    },
    journal: {
      list: async () => [...trades].sort((a, b) => (b.closedAt ?? b.openedAt) - (a.closedAt ?? a.openedAt)),
      save: async (t) => { trades = [...trades.filter((x) => x.id !== t.id), t]; jl.forEach((l) => l()); return t; },
      remove: async (id) => { trades = trades.filter((x) => x.id !== id); jl.forEach((l) => l()); },
      addScreenshot: async () => null,
      screenshot: async () => { throw new Error('Aperçu navigateur : captures indisponibles.'); },
      deleteScreenshot: async () => {},
      onChanged: (cb) => { jl.add(cb); return () => { jl.delete(cb); }; },
    },
    positions: {
      list: async () => positions,
      save: async (p) => { const ex = positions.find((x) => x.id === p.id); const n = { ...p, createdAt: ex?.createdAt ?? Date.now() }; positions = ex ? positions.map((x) => (x.id === p.id ? n : x)) : [n, ...positions]; pl.forEach((l) => l()); return n; },
      remove: async (id) => { positions = positions.filter((x) => x.id !== id); pl.forEach((l) => l()); },
      close: async (id, exit, result, currency, strategy, comment) => {
        const p = positions.find((x) => x.id === id)!;
        const t: Trade = { id: `tr-${id}`, symbol: p.instrument, side: p.side, entry: p.entry, stopLoss: p.stopLoss, takeProfit: p.takeProfit, exit, volume: p.volume,
          openedAt: p.openedAt ?? p.createdAt, closedAt: Date.now(), result, currency, strategy, comment, screenshots: [] };
        trades = [...trades, t];
        positions = positions.map((x) => (x.id === id ? { ...x, status: 'clôturée' as const } : x));
        pl.forEach((l) => l()); jl.forEach((l) => l());
        return t;
      },
      onChanged: (cb) => { pl.add(cb); return () => { pl.delete(cb); }; },
    },
    files: {
      saveCsv: async (name, content) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }));
        a.download = name; a.click();
        return name;
      },
      exportBackup: async () => { throw new Error('Aperçu navigateur : sauvegarde disponible dans l’application Windows.'); },
      inspectBackup: async () => { throw new Error('Aperçu navigateur : restauration disponible dans l’application Windows.'); },
      restoreBackup: async () => { throw new Error('indisponible'); },
      relaunch: async () => { location.reload(); },
    },
    keys: {
      list: async () => [],
      set: async () => { throw new Error('Aperçu navigateur : le chiffrement Windows n’est pas disponible, la clé n’est pas enregistrée.'); },
      remove: async () => {},
    },
    updates: {
      status: async () => ({ state: 'indisponible' as const, current: 'aperçu', latest: null, progress: null, message: 'Aperçu navigateur.', notes: null }),
      check: async () => ({ state: 'indisponible' as const, current: 'aperçu', latest: null, progress: null, message: 'Aperçu navigateur.', notes: null }),
      download: async () => ({ state: 'indisponible' as const, current: 'aperçu', latest: null, progress: null, message: 'Aperçu navigateur.', notes: null }),
      install: async () => {},
      onChanged: () => () => {},
    },
    setZoom: (f: number) => { document.documentElement.style.zoom = String(f); },
    settings: {
      get: async () => settings,
      set: async (s) => { settings = { ...settings, ...s }; return { settings, loginItem: { applied: false, reason: 'Aperçu navigateur.' } }; },
    },
  };
}

export const client: DataClient = window.tradeDesk ? { ...window.tradeDesk, mode: 'electron' } : browserClient();
