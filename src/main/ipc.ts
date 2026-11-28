/**
 * Canaux IPC déclarés (liste blanche). Chaque message entrant est validé ; l'expéditeur doit être
 * la fenêtre principale de l'application.
 */
import { ipcMain, type WebContents } from 'electron';
import type { AlertService } from './alerts-service';
import type { FeedManager, FeedMode } from './feeds/manager';
import type { SoundLibrary } from './sounds';
import { asAlert, asLimit, asSessionRule, asSymbol, asSymbols, asTimeframe } from './validate';

export interface AppSettings { closeToTray: boolean; startWithWindows: boolean; trayHintShown: boolean }

export const CHANNELS = {
  info: 'app:info',
  symbols: 'feed:symbols',
  history: 'feed:history',
  subscribe: 'feed:subscribe',
  status: 'feed:status',
  setMode: 'feed:set-mode',
  alertsList: 'alerts:list',
  alertsSave: 'alerts:save',
  alertsSetActive: 'alerts:set-active',
  alertsDelete: 'alerts:delete',
  alertsEvents: 'alerts:events',
  alertsClearEvents: 'alerts:clear-events',
  rulesList: 'sessions:rules',
  rulesSave: 'sessions:save-rule',
  settingsGet: 'app:settings',
  settingsSet: 'app:set-settings',
  soundsList: 'sounds:list',
  soundsImport: 'sounds:import',
  soundsRead: 'sounds:read',
  soundsDelete: 'sounds:delete',
  // événements poussés vers l'interface
  quote: 'feed:quote',
  statusChanged: 'feed:status-changed',
  symbolsChanged: 'feed:symbols-changed',
  alertsChanged: 'alerts:changed',
  notify: 'alerts:notify',
} as const;

export interface IpcDeps {
  feed: FeedManager;
  alerts: AlertService;
  isTrusted: (wc: WebContents) => boolean;
  appInfo: () => object;
  onModeChange: (m: FeedMode) => void;
  getSettings: () => AppSettings;
  setSettings: (s: Partial<AppSettings>) => unknown;
  sounds: SoundLibrary;
  /** Boîte de dialogue Windows « Ouvrir » filtrée sur les fichiers audio ; null si annulée. */
  pickSoundFile: () => Promise<string | null>;
}

export function registerIpc(d: IpcDeps) {
  const { feed, alerts } = d;
  const windows = new Set<WebContents>();

  const attach = (wc: WebContents) => {
    if (windows.has(wc)) return;
    windows.add(wc);
    const send = (ch: string, v?: unknown) => { if (!wc.isDestroyed()) wc.send(ch, v); };
    const offs = [
      feed.subscribe([], (q) => send(CHANNELS.quote, q)),
      feed.onStatus((s) => send(CHANNELS.statusChanged, s)),
      feed.onSymbolsChanged(() => send(CHANNELS.symbolsChanged)),
      alerts.onChange((ev) => send(CHANNELS.alertsChanged, ev.type)),
    ];
    wc.once('destroyed', () => { offs.forEach((o) => o()); windows.delete(wc); });
  };

  /** Gestionnaire protégé : expéditeur vérifié avant toute lecture des arguments. */
  const handle = (ch: string, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(ch, (e, ...args) => {
      if (!d.isTrusted(e.sender)) throw new Error('expéditeur IPC non autorisé');
      attach(e.sender);
      return fn(...args);
    });

  handle(CHANNELS.info, () => d.appInfo());
  handle(CHANNELS.symbols, () => feed.listSymbols());
  handle(CHANNELS.status, () => feed.status());
  handle(CHANNELS.history, (symbol, tf, limit) => feed.getHistory(asSymbol(symbol), asTimeframe(tf), asLimit(limit)));
  handle(CHANNELS.subscribe, (symbols) => {
    const list = asSymbols(symbols);
    feed.setWanted('fenêtre', list);
    return list.length;
  });
  handle(CHANNELS.setMode, (mode) => {
    if (mode !== 'réel' && mode !== 'démo') throw new Error('mode invalide');
    feed.setMode(mode);
    d.onModeChange(mode);
    return feed.status();
  });

  handle(CHANNELS.alertsList, () => alerts.list());
  handle(CHANNELS.alertsSave, (a) => alerts.upsert(asAlert(a)));
  handle(CHANNELS.alertsSetActive, (id, active) => alerts.setActive(String(id), active === true));
  handle(CHANNELS.alertsDelete, (id) => alerts.remove(String(id)));
  handle(CHANNELS.alertsEvents, (limit) => alerts.events(asLimit(limit ?? 200, 2000)));
  handle(CHANNELS.alertsClearEvents, () => alerts.clearEvents());
  handle(CHANNELS.rulesList, () => alerts.sessionRules());
  handle(CHANNELS.rulesSave, (r) => alerts.saveSessionRule(asSessionRule(r)));
  handle(CHANNELS.settingsGet, () => d.getSettings());
  handle(CHANNELS.settingsSet, (s) => {
    if (!s || typeof s !== 'object') throw new Error('réglages invalides');
    return d.setSettings(s as Partial<AppSettings>);
  });

  handle(CHANNELS.soundsList, () => d.sounds.list());
  handle(CHANNELS.soundsImport, async () => {
    const path = await d.pickSoundFile();
    return path ? d.sounds.import(path) : null;
  });
  handle(CHANNELS.soundsRead, (id) => d.sounds.read(String(id)));
  handle(CHANNELS.soundsDelete, (id) => d.sounds.remove(String(id)));

  // renvoi des dernières cotations connues après un abonnement
  ipcMain.on('feed:replay', (e, symbols: unknown) => {
    if (!d.isTrusted(e.sender)) return;
    try { for (const s of asSymbols(symbols)) { const q = feed.lastQuote(s); if (q) e.sender.send(CHANNELS.quote, q); } } catch { /* ignoré */ }
  });
}
