/** Pont minimal et typé entre l'interface et le processus principal. Aucun accès Node exposé. */
import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from 'electron';
import type { PriceAlert } from '../core/alerts';
import type { Candle, Quote, Timeframe } from '../core/feed';
import type { SessionRule } from '../core/sessionAlerts';
import type { Notification } from '../main/alerts-service';
import type { AlertEvent } from '../main/db/database';
import type { FeedMode, FeedStatus, FeedSymbol } from '../main/feeds/manager';
import type { AppSettings } from '../main/ipc';
import type { SoundEntry } from '../main/sounds';
import type { EconEvent, EventRule } from '../core/calendar';
import type { Trade } from '../core/journal';
import type { CalendarStatus } from '../main/calendar-service';
import type { TrackedPosition } from '../main/db/database';
import type { UpdateStatus } from '../main/updater';

function on<T>(channel: string, cb: (v: T) => void) {
  const h = (_e: IpcRendererEvent, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
}

const api = {
  info: (): Promise<{ version: string; packaged: boolean }> => ipcRenderer.invoke('app:info'),
  symbols: (): Promise<FeedSymbol[]> => ipcRenderer.invoke('feed:symbols'),
  status: (): Promise<FeedStatus> => ipcRenderer.invoke('feed:status'),
  setMode: (mode: FeedMode): Promise<FeedStatus> => ipcRenderer.invoke('feed:set-mode', mode),
  history: (symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> => ipcRenderer.invoke('feed:history', symbol, tf, limit),
  subscribe: async (symbols: string[]): Promise<number> => {
    const n = await ipcRenderer.invoke('feed:subscribe', symbols);
    ipcRenderer.send('feed:replay', symbols);
    return n;
  },
  onQuote: (cb: (q: Quote) => void) => on('feed:quote', cb),
  onStatus: (cb: (s: FeedStatus) => void) => on('feed:status-changed', cb),
  onSymbolsChanged: (cb: () => void) => on('feed:symbols-changed', cb),
  alerts: {
    list: (): Promise<PriceAlert[]> => ipcRenderer.invoke('alerts:list'),
    save: (a: PriceAlert): Promise<PriceAlert> => ipcRenderer.invoke('alerts:save', a),
    setActive: (id: string, active: boolean): Promise<void> => ipcRenderer.invoke('alerts:set-active', id, active),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('alerts:delete', id),
    events: (limit = 200): Promise<AlertEvent[]> => ipcRenderer.invoke('alerts:events', limit),
    clearEvents: (): Promise<void> => ipcRenderer.invoke('alerts:clear-events'),
    rules: (): Promise<SessionRule[]> => ipcRenderer.invoke('sessions:rules'),
    saveRule: (r: SessionRule): Promise<SessionRule> => ipcRenderer.invoke('sessions:save-rule', r),
    onChanged: (cb: (type: string) => void) => on('alerts:changed', cb),
    onNotify: (cb: (n: Notification) => void) => on('alerts:notify', cb),
  },
  sounds: {
    list: (): Promise<SoundEntry[]> => ipcRenderer.invoke('sounds:list'),
    /** Ouvre la boîte de dialogue Windows ; null si l'utilisateur annule. */
    import: (): Promise<SoundEntry | null> => ipcRenderer.invoke('sounds:import'),
    read: (id: string): Promise<Uint8Array> => ipcRenderer.invoke('sounds:read', id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('sounds:delete', id),
  },
  calendar: {
    events: (from: number, to: number): Promise<EconEvent[]> => ipcRenderer.invoke('calendar:events', from, to),
    status: (): Promise<CalendarStatus> => ipcRenderer.invoke('calendar:status'),
    refresh: (): Promise<string | null> => ipcRenderer.invoke('calendar:refresh'),
    rules: (): Promise<EventRule[]> => ipcRenderer.invoke('calendar:rules'),
    saveRule: (r: EventRule): Promise<EventRule> => ipcRenderer.invoke('calendar:save-rule', r),
    deleteRule: (id: string): Promise<void> => ipcRenderer.invoke('calendar:delete-rule', id),
    onChanged: (cb: () => void) => on('calendar:changed', cb),
  },
  journal: {
    list: (): Promise<Trade[]> => ipcRenderer.invoke('journal:list'),
    save: (t: Trade): Promise<Trade> => ipcRenderer.invoke('journal:save', t),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('journal:delete', id),
    addScreenshot: (): Promise<string | null> => ipcRenderer.invoke('journal:add-screenshot'),
    screenshot: (name: string): Promise<{ mime: string; data: Uint8Array }> => ipcRenderer.invoke('journal:screenshot', name),
    deleteScreenshot: (name: string): Promise<void> => ipcRenderer.invoke('journal:delete-screenshot', name),
    onChanged: (cb: () => void) => on('journal:changed', cb),
  },
  positions: {
    list: (): Promise<TrackedPosition[]> => ipcRenderer.invoke('positions:list'),
    save: (p: TrackedPosition): Promise<TrackedPosition> => ipcRenderer.invoke('positions:save', p),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('positions:delete', id),
    close: (id: string, exit: number, result: number, currency: string, strategy: string, comment: string): Promise<Trade> =>
      ipcRenderer.invoke('positions:close', id, exit, result, currency, strategy, comment),
    onChanged: (cb: () => void) => on('positions:changed', cb),
  },
  files: {
    saveCsv: (name: string, content: string): Promise<string | null> => ipcRenderer.invoke('files:save-csv', name, content),
    exportBackup: (ui: Record<string, string>): Promise<string | null> => ipcRenderer.invoke('backup:export', ui),
    inspectBackup: (): Promise<{ token: string; summary: string; file: string } | null> => ipcRenderer.invoke('backup:inspect'),
    restoreBackup: (token: string): Promise<{ ui: Record<string, string>; safetyCopy: string }> => ipcRenderer.invoke('backup:restore', token),
    relaunch: (): Promise<void> => ipcRenderer.invoke('app:relaunch'),
  },
  keys: {
    list: (): Promise<{ provider: string; masked: string; updatedAt: number }[]> => ipcRenderer.invoke('keys:list'),
    set: (provider: string, key: string): Promise<void> => ipcRenderer.invoke('keys:set', provider, key),
    remove: (provider: string): Promise<void> => ipcRenderer.invoke('keys:delete', provider),
  },
  updates: {
    status: (): Promise<UpdateStatus> => ipcRenderer.invoke('update:status'),
    check: (): Promise<UpdateStatus> => ipcRenderer.invoke('update:check'),
    download: (): Promise<UpdateStatus> => ipcRenderer.invoke('update:download'),
    install: (): Promise<void> => ipcRenderer.invoke('update:install'),
    onChanged: (cb: (s: UpdateStatus) => void) => on('update:changed', cb),
  },
  /** Taille d'affichage (1 = 100 %). */
  setZoom: (f: number) => { if (f >= 0.8 && f <= 1.5) webFrame.setZoomFactor(f); },
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('app:settings'),
    set: (s: Partial<AppSettings>): Promise<{ settings: AppSettings; loginItem: { applied: boolean; reason?: string } }> => ipcRenderer.invoke('app:set-settings', s),
  },
};

export type TradeDeskApi = typeof api;
contextBridge.exposeInMainWorld('tradeDesk', api);
