/**
 * Processus principal : fenêtre sécurisée (contextIsolation, sandbox, pas de nodeIntegration), instance unique,
 * barre système, démarrage avec Windows, connecteurs de prix, service d'alertes, base SQLite locale.
 */
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, safeStorage, session, shell, Tray } from 'electron';
import { AlertService, type Notification as TdNotification } from './alerts-service';
import { Store } from './db/database';
import { BinanceProvider } from './feeds/binance';
import { FeedManager, type FeedMode } from './feeds/manager';
import { Mt5Provider } from './feeds/mt5';
import { YahooProvider } from './feeds/yahoo';
import { registerIpc, type AppSettings } from './ipc';
import { runSmoke } from './smoke';
import { AUDIO_EXT, SoundLibrary } from './sounds';
import { CalendarService } from './calendar-service';
import { DataService } from './data-service';
import { registerDataIpc } from './ipc-data';
import { PositionsService } from './positions-service';
import { Updater } from './updater';
import { ipcMain } from 'electron';

// dossier de données séparé (tests automatisés) : jamais les données de l'utilisateur
if (process.env.TRADEDESK_USERDATA) { mkdirSync(process.env.TRADEDESK_USERDATA, { recursive: true }); app.setPath('userData', process.env.TRADEDESK_USERDATA); }
else {
  // même dossier en développement et dans la version installée : %APPDATA%\TRADE DESK
  const target = join(app.getPath('appData'), 'TRADE DESK');
  const legacy = join(app.getPath('appData'), 'trade-desk');
  if (!existsSync(target) && existsSync(legacy)) cpSync(legacy, target, { recursive: true }); // reprise des anciennes données, sans les effacer
  app.setPath('userData', target);
}

const SMOKE = process.env.TRADEDESK_SMOKE === '1';
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let feed: FeedManager;
let store: Store;
let alerts: AlertService;
let calendar: CalendarService;
let positions: PositionsService;
let updater: Updater;
const sentNotifications: { title: string; body: string }[] = [];

const DEFAULT_SETTINGS: AppSettings = { closeToTray: true, startWithWindows: false, trayHintShown: false };
const resource = (f: string) => (app.isPackaged ? join(process.resourcesPath, f) : join(app.getAppPath(), f));
const bridgePath = () => resource(join('bridge', 'mt5_bridge.py'));
const iconPath = () => resource(join('resources', 'tray.png'));

function settings(): AppSettings { return { ...DEFAULT_SETTINGS, ...store.getSetting<Partial<AppSettings>>('app', {}) }; }

function loadMode(): FeedMode {
  if (process.env.TRADEDESK_MODE === 'démo' || process.env.TRADEDESK_MODE === 'demo') return 'démo';
  if (process.env.TRADEDESK_MODE === 'réel') return 'réel';
  const m = store.getSetting<string | null>('feedMode', null);
  if (m) return m === 'démo' ? 'démo' : 'réel';
  // ancien fichier de l'étape 3
  try { return JSON.parse(readFileSync(join(app.getPath('userData'), 'feed.json'), 'utf8')).mode === 'démo' ? 'démo' : 'réel'; } catch { return 'réel'; }
}

function showWindow() {
  if (!win) createWindow(true);
  else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

/** Démarrage avec Windows : effectif uniquement dans la version installée (sinon Electron seul serait lancé). */
function applyLoginItem(enabled: boolean): { applied: boolean; reason?: string } {
  if (!app.isPackaged) return { applied: false, reason: 'Effectif dans la version installée (.exe) uniquement.' };
  app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
  return { applied: true };
}

const notifier = {
  notify(n: TdNotification) {
    if (n.windows && Notification.isSupported()) {
      const no = new Notification({ title: n.title, body: n.body, silent: true, icon: nativeImage.createFromPath(iconPath()) });
      no.on('click', () => showWindow());
      no.show();
      sentNotifications.push({ title: n.title, body: n.body });
    }
    // son et notification visuelle : joués par l'interface (même cachée dans la barre système)
    if (win && !win.isDestroyed()) win.webContents.send('alerts:notify', n);
    updateTray();
  },
};

function updateTray() {
  if (!tray) return;
  const n = alerts.activeCount();
  const s = settings();
  tray.setToolTip(`TRADE DESK — ${n} alerte${n > 1 ? 's' : ''} active${n > 1 ? 's' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir TRADE DESK', click: () => showWindow() },
    { label: `${n} alerte${n > 1 ? 's' : ''} de prix active${n > 1 ? 's' : ''}`, enabled: false },
    { type: 'separator' },
    { label: 'Réduire dans la barre système à la fermeture', type: 'checkbox', checked: s.closeToTray,
      click: (i) => { store.setSetting('app', { ...settings(), closeToTray: i.checked }); updateTray(); } },
    { label: 'Démarrer avec Windows', type: 'checkbox', checked: s.startWithWindows, enabled: app.isPackaged,
      click: (i) => { store.setSetting('app', { ...settings(), startWithWindows: i.checked }); applyLoginItem(i.checked); updateTray(); } },
    { type: 'separator' },
    { label: 'Quitter (les alertes s’arrêtent)', click: () => { quitting = true; app.quit(); } },
  ]));
}

function createWindow(show: boolean) {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    backgroundColor: '#0b0f17', show: false, title: 'TRADE DESK',
    icon: resource(join('build', 'icon.png')),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0f17', symbolColor: '#8b95a7', height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
      // les alertes doivent sonner fenêtre cachée : pas de ralentissement en arrière-plan, son sans clic préalable
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (show) win.once('ready-to-show', () => win?.show());

  win.on('close', (e) => {
    if (quitting || SMOKE || !settings().closeToTray) return;
    e.preventDefault();
    win?.hide();
    const s = settings();
    if (!s.trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'TRADE DESK continue en arrière-plan', body: 'Les alertes restent actives. Clic droit sur l’icône de la barre système pour quitter.', silent: true }).show();
      store.setSetting('app', { ...s, trayHintShown: true });
    }
  });
  win.on('closed', () => { win = null; });

  win.webContents.on('will-navigate', (e, url) => { if (url !== win?.webContents.getURL()) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (SMOKE) runSmoke(win, () => sentNotifications);
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  if (app.isPackaged) Menu.setApplicationMenu(null); // pas de menu Electron (ni d'outils de développement) dans la version installée
  app.setAppUserModelId(app.isPackaged ? 'com.tradedesk.app' : process.execPath); // requis pour les notifications Windows
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'notifications'));

  store = new Store(join(app.getPath('userData'), 'tradedesk.sqlite'));
  feed = new FeedManager([new Mt5Provider(bridgePath()), new BinanceProvider(), new YahooProvider()], loadMode());
  feed.start();
  alerts = new AlertService(store, feed, notifier);
  alerts.start();
  alerts.onChange(() => updateTray());
  calendar = new CalendarService(store, notifier);
  calendar.start({ autoRefresh: !SMOKE || process.env.TRADEDESK_SMOKE_CALENDAR === '1' });
  positions = new PositionsService(store, feed, notifier);
  positions.start();
  const ud = app.getPath('userData');
  const data = new DataService(store, { sounds: join(ud, 'sounds'), screenshots: join(ud, 'screenshots'), backups: join(ud, 'backups') },
    { available: () => safeStorage.isEncryptionAvailable(), encrypt: (s) => new Uint8Array(safeStorage.encryptString(s)) });
  const broadcast = (ch: string) => { if (win && !win.isDestroyed()) win.webContents.send(ch); };
  calendar.onChange(() => broadcast('calendar:changed'));
  updater = new Updater((title, body) => notifier.notify({ title, body, sound: null, windows: true, app: true }), SMOKE);
  updater.onChange((s) => { if (win && !win.isDestroyed()) win.webContents.send('update:changed', s); });
  const trusted = (e: Electron.IpcMainInvokeEvent) => { if (e.sender !== win?.webContents) throw new Error('expéditeur IPC non autorisé'); };
  ipcMain.handle('update:status', (e) => { trusted(e); return updater.get(); });
  ipcMain.handle('update:check', (e) => { trusted(e); return updater.check(); });
  ipcMain.handle('update:download', (e) => { trusted(e); return updater.download(); });
  ipcMain.handle('update:install', (e) => { trusted(e); updater.install(() => { quitting = true; }); });
  updater.start();
  positions.onChange(() => broadcast('positions:changed'));
  registerDataIpc({
    isTrusted: (wc) => wc === win?.webContents, calendar, positions, data, store, appVersion: () => app.getVersion(), broadcast,
    relaunch: () => { quitting = true; app.relaunch(); app.exit(0); },
    dialogs: {
      save: async (title, defaultPath, filters) => {
        const r = win ? await dialog.showSaveDialog(win, { title, defaultPath, filters }) : await dialog.showSaveDialog({ title, defaultPath, filters });
        return r.canceled || !r.filePath ? null : r.filePath;
      },
      open: async (title, filters) => {
        const o = { title, filters, properties: ['openFile' as const] };
        const r = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o);
        return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
      },
    },
  });

  registerIpc({
    feed, alerts, isTrusted: (wc) => wc === win?.webContents,
    appInfo: () => ({ version: app.getVersion(), packaged: app.isPackaged }),
    onModeChange: (m) => store.setSetting('feedMode', m),
    getSettings: settings,
    setSettings: (s) => {
      const next = { ...settings(), closeToTray: !!s.closeToTray, startWithWindows: !!s.startWithWindows };
      store.setSetting('app', next);
      const r = applyLoginItem(next.startWithWindows);
      updateTray();
      return { settings: next, loginItem: r };
    },
    sounds: new SoundLibrary(join(app.getPath('userData'), 'sounds')),
    pickSoundFile: async () => {
      const opts = { title: 'Choisir un son d’alerte', properties: ['openFile' as const],
        filters: [{ name: 'Fichiers audio', extensions: AUDIO_EXT.map((e) => e.slice(1)) }] };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
  });

  if (!SMOKE) {
    tray = new Tray(nativeImage.createFromPath(iconPath()));
    tray.on('double-click', () => showWindow());
    updateTray();
  }
  createWindow(!process.argv.includes('--hidden'));
});

app.on('before-quit', () => { quitting = true; updater?.stop(); alerts?.stop(); calendar?.stop(); positions?.stop(); feed?.stop(); store?.close(); });
app.on('window-all-closed', () => { if (!tray || !settings().closeToTray) app.quit(); });
