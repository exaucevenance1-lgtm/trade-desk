/**
 * Canaux IPC de l'étape 5 : calendrier, journal, positions, fichiers (CSV, sauvegardes), clés API.
 * Même règle que ipc.ts : expéditeur vérifié, chaque objet reconstruit champ par champ.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { ipcMain, type WebContents } from 'electron';
import type { EventRule, Impact } from '../core/calendar';
import type { Trade } from '../core/journal';
import type { CalendarService } from './calendar-service';
import type { Backup, DataService } from './data-service';
import type { TrackedPosition } from './db/database';
import type { PositionsService } from './positions-service';
import { asSymbol, isSound } from './validate';

export interface Dialogs {
  save(title: string, defaultName: string, filters: { name: string; extensions: string[] }[]): Promise<string | null>;
  open(title: string, filters: { name: string; extensions: string[] }[]): Promise<string | null>;
}

const num = (x: unknown, name: string, opt = false): number | null => {
  if (opt && (x === null || x === undefined)) return null;
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${name} invalide`);
  return x;
};
const str = (x: unknown, max: number, name: string) => {
  if (x === undefined || x === null) return '';
  if (typeof x !== 'string' || x.length > max) throw new Error(`${name} invalide`);
  return x;
};
const id = (x: unknown) => { if (typeof x !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(x)) throw new Error('identifiant invalide'); return x; };
const side = (x: unknown) => { if (x !== 'BUY' && x !== 'SELL') throw new Error('sens invalide'); return x; };

export function asTrade(x: unknown): Trade {
  const t = (x ?? {}) as Record<string, unknown>;
  const shots = Array.isArray(t.screenshots) ? t.screenshots.filter((s) => typeof s === 'string' && /^[A-Za-z0-9 _.-]{1,80}$/.test(s)).slice(0, 10) as string[] : [];
  return {
    id: id(t.id), symbol: asSymbol(t.symbol), side: side(t.side), entry: num(t.entry, 'entrée')!, stopLoss: num(t.stopLoss, 'SL', true),
    takeProfit: num(t.takeProfit, 'TP', true), exit: num(t.exit, 'sortie', true), volume: num(t.volume, 'volume')!,
    openedAt: num(t.openedAt, 'date d’ouverture')!, closedAt: num(t.closedAt, 'date de clôture', true), result: num(t.result, 'résultat', true),
    currency: str(t.currency, 5, 'devise') || 'USC', strategy: str(t.strategy, 60, 'stratégie'), comment: str(t.comment, 4000, 'commentaire'), screenshots: shots,
  };
}

export function asPosition(x: unknown): TrackedPosition {
  const p = (x ?? {}) as Record<string, unknown>;
  const status = p.status === 'ouverte' || p.status === 'clôturée' ? p.status : 'préparée';
  return {
    id: id(p.id), instrument: asSymbol(p.instrument), symbol: asSymbol(p.symbol), side: side(p.side), entry: num(p.entry, 'entrée')!,
    stopLoss: num(p.stopLoss, 'SL')!, takeProfit: num(p.takeProfit, 'TP', true), volume: num(p.volume, 'volume')!, status,
    createdAt: 0, openedAt: num(p.openedAt, 'ouverture', true), note: str(p.note, 500, 'note'), proximityPct: num(p.proximityPct ?? 20, 'seuil')!,
    alerted: { sl: false, tp: false, slHit: false, tpHit: false },
  };
}

const IMPACTS: Impact[] = ['élevé', 'moyen', 'faible', 'férié'];
export function asEventRule(x: unknown): EventRule {
  const r = (x ?? {}) as Record<string, unknown>;
  if (!Array.isArray(r.currencies) || !Array.isArray(r.impacts) || !Array.isArray(r.minutesBefore)) throw new Error('règle invalide');
  return {
    id: id(r.id), currencies: r.currencies.filter((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)) as string[],
    impacts: r.impacts.filter((i) => IMPACTS.includes(i as Impact)) as Impact[],
    minutesBefore: r.minutesBefore.map((m) => num(m, 'délai')!).slice(0, 12), sound: isSound(r.sound) ? r.sound : 'alarme', enabled: r.enabled === true,
  };
}

export interface DataDeps {
  isTrusted: (wc: WebContents) => boolean;
  calendar: CalendarService;
  positions: PositionsService;
  data: DataService;
  store: { listTrades(): Trade[]; saveTrade(t: Trade): void; deleteTrade(id: string): void };
  dialogs: Dialogs;
  appVersion: () => string;
  relaunch: () => void;
  broadcast: (channel: string) => void;
}

export function registerDataIpc(d: DataDeps) {
  const handle = (ch: string, fn: (...a: unknown[]) => unknown) =>
    ipcMain.handle(ch, (e, ...args) => { if (!d.isTrusted(e.sender)) throw new Error('expéditeur IPC non autorisé'); return fn(...args); });
  const pending = new Map<string, Backup>();

  // calendrier
  handle('calendar:events', (from, to) => d.calendar.events(num(from, 'début')!, num(to, 'fin')!));
  handle('calendar:status', () => d.calendar.status());
  handle('calendar:refresh', () => d.calendar.refresh(true));
  handle('calendar:rules', () => d.calendar.rulesList());
  handle('calendar:save-rule', (r) => d.calendar.saveRule(asEventRule(r)));
  handle('calendar:delete-rule', (r) => d.calendar.deleteRule(id(r)));

  // journal
  handle('journal:list', () => d.store.listTrades());
  handle('journal:save', (t) => { const tr = asTrade(t); d.store.saveTrade(tr); d.broadcast('journal:changed'); return tr; });
  handle('journal:delete', (t) => { d.store.deleteTrade(id(t)); d.broadcast('journal:changed'); });
  handle('journal:add-screenshot', async () => {
    const p = await d.dialogs.open('Ajouter une capture du graphique', [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]);
    return p ? d.data.importScreenshot(p) : null;
  });
  handle('journal:screenshot', (n) => d.data.readScreenshot(String(n)));
  handle('journal:delete-screenshot', (n) => d.data.deleteScreenshot(String(n)));

  // positions
  handle('positions:list', () => d.positions.list());
  handle('positions:save', (p) => d.positions.save(asPosition(p)));
  handle('positions:delete', (p) => d.positions.remove(id(p)));
  handle('positions:close', (pid, exit, result, currency, strategy, comment) => {
    const t = d.positions.close(id(pid), num(exit, 'sortie')!, num(result, 'résultat')!, str(currency, 5, 'devise') || 'USC', str(strategy, 60, 'stratégie'), str(comment, 4000, 'commentaire'));
    d.broadcast('journal:changed');
    return t;
  });

  // fichiers : CSV et sauvegardes
  handle('files:save-csv', async (name, content) => {
    const text = str(content, 20 * 1024 * 1024, 'contenu');
    const safe = str(name, 80, 'nom').replace(/[^A-Za-z0-9 _.-]/g, '') || 'export.csv';
    const p = await d.dialogs.save('Exporter en CSV', safe, [{ name: 'CSV (Excel)', extensions: ['csv'] }]);
    if (!p) return null;
    writeFileSync(p, text, 'utf8');
    return p;
  });
  handle('backup:export', async (ui) => {
    if (!ui || typeof ui !== 'object') throw new Error('état de l’interface invalide');
    const uiState = Object.fromEntries(Object.entries(ui as Record<string, unknown>).filter(([k, v]) => k.startsWith('tradedesk:') && typeof v === 'string')) as Record<string, string>;
    const p = await d.dialogs.save('Sauvegarder les données TRADE DESK', `tradedesk-sauvegarde-${new Date().toISOString().slice(0, 10)}.tdbackup`,
      [{ name: 'Sauvegarde TRADE DESK', extensions: ['tdbackup'] }]);
    if (!p) return null;
    writeFileSync(p, JSON.stringify(d.data.buildBackup(uiState, d.appVersion())), 'utf8');
    return p;
  });
  handle('backup:inspect', async () => {
    const p = await d.dialogs.open('Restaurer une sauvegarde', [{ name: 'Sauvegarde TRADE DESK', extensions: ['tdbackup', 'json'] }]);
    if (!p) return null;
    const { backup, summary } = d.data.inspect(readFileSync(p, 'utf8'));
    const token = randomUUID();
    pending.clear();
    pending.set(token, backup);
    return { token, summary, file: p };
  });
  handle('backup:restore', (token) => {
    const b = pending.get(String(token));
    if (!b) throw new Error('aucune sauvegarde en attente');
    pending.clear();
    return d.data.restore(b);
  });
  handle('app:relaunch', () => d.relaunch());

  // clés API (jamais renvoyées en clair)
  handle('keys:list', () => d.data.listApiKeys());
  handle('keys:set', (p, k) => d.data.setApiKey(String(p), String(k)));
  handle('keys:delete', (p) => d.data.deleteApiKey(String(p)));
}
