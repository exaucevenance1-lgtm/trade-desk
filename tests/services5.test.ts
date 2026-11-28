/**
 * Services de l'étape 5 sur une vraie base SQLite temporaire : calendrier (cache, limite de requêtes, rappels),
 * positions suivies (alertes SL / TP, clôture vers le journal), sauvegarde → restauration, clés API, validation IPC.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Quote } from '../src/core/feed';
import type { Notification, QuoteSource } from '../src/main/alerts-service';
import { CalendarService } from '../src/main/calendar-service';
import { DataService } from '../src/main/data-service';
import { Store, type TrackedPosition } from '../src/main/db/database';
import { asPosition, asTrade } from '../src/main/ipc-data';
import { PositionsService } from '../src/main/positions-service';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'td5-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const WEEK = readFileSync('tests/fixtures/ff-calendar-week.json', 'utf8');
const LIMITED = readFileSync('tests/fixtures/ff-rate-limited.html', 'utf8');
const fakeFetch = (seq: { status: number; body: string }[], calls: { n: number }) => (async () => {
  const r = seq[Math.min(calls.n++, seq.length - 1)];
  return { ok: r.status === 200, status: r.status, text: async () => r.body };
}) as unknown as typeof fetch;

describe('calendrier : cache et limite de requêtes', () => {
  it('téléchargement → cache en base ; pas de nouvelle requête avant 1 h', async () => {
    const store = new Store(join(dir, 'a.sqlite'));
    const calls = { n: 0 };
    const now = { t: Date.parse('2026-11-25T10:00:00Z') };
    const cal = new CalendarService(store, { notify: () => {} }, fakeFetch([{ status: 200, body: WEEK }], calls), () => now.t);
    await cal.refreshIfDue();
    expect(calls.n).toBe(1);
    expect(cal.events(Date.parse('2026-11-22T00:00Z'), Date.parse('2026-11-29T00:00Z'))).toHaveLength(77);
    now.t += 30 * 60e3; await cal.refreshIfDue();
    expect(calls.n).toBe(1); // moins d'une heure : pas de requête
    now.t += 31 * 60e3; await cal.refreshIfDue();
    expect(calls.n).toBe(2);
    store.close();
  });
  it('page « Rate Limited » : erreur claire, cache conservé, pause de 2 h, refus poli d’une mise à jour manuelle', async () => {
    const store = new Store(join(dir, 'b.sqlite'));
    const calls = { n: 0 };
    const now = { t: Date.parse('2026-11-25T10:00:00Z') };
    const cal = new CalendarService(store, { notify: () => {} }, fakeFetch([{ status: 200, body: WEEK }, { status: 200, body: LIMITED }], calls), () => now.t);
    await cal.refresh();
    now.t += 2 * 3600e3;
    expect(await cal.refresh()).toMatch(/Limite de requêtes/);
    expect(cal.events(0, Infinity)).toHaveLength(77); // les données en cache restent
    now.t += 30 * 60e3;
    expect(await cal.refresh(true)).toMatch(/prochaine mise à jour possible dans \d+ min/);
    expect(calls.n).toBe(2);
    store.close();
  });
  it('rappel avant un événement à fort impact, une seule fois', async () => {
    const store = new Store(join(dir, 'c.sqlite'));
    const sent: Notification[] = [];
    const now = { t: Date.parse('2026-11-25T12:00:00Z') };
    const cal = new CalendarService(store, { notify: (n) => sent.push(n) }, fakeFetch([{ status: 200, body: WEEK }], { n: 0 }), () => now.t);
    cal.start(); // lance lui-même le premier téléchargement (un second appel immédiat serait refusé par la limite)
    for (let i = 0; i < 20 && cal.events(0, Infinity).length === 0; i++) await new Promise((r) => setTimeout(r, 5));
    expect(cal.events(0, Infinity)).toHaveLength(77);
    cal.saveRule({ id: 'usd', currencies: ['USD'], impacts: ['élevé'], minutesBefore: [30], sound: 'bip', enabled: true });
    now.t = Date.parse('2026-11-25T13:00:30Z'); // PCE et PIB US à 13:30 UTC
    cal.tick(); cal.tick();
    expect(sent.length).toBeGreaterThanOrEqual(1);
    expect(sent.every((n) => /USD · .* dans 30 min/.test(n.body))).toBe(true);
    const count = sent.length;
    cal.tick();
    expect(sent.length).toBe(count);
    cal.stop(); store.close();
  });
});

class FakeFeed implements QuoteSource {
  cb: ((q: Quote) => void) | null = null;
  wanted = new Map<string, string[]>();
  subscribe(_s: string[], cb: (q: Quote) => void) { this.cb = cb; return () => {}; }
  setWanted(k: string, s: string[]) { this.wanted.set(k, s); }
  push(last: number) {
    this.cb?.({ symbol: 'XAUUSD', bid: last, ask: last, last, open: last, high: last, low: last, prevClose: last, change: 0, changePct: 0,
      volume: null, time: Date.now(), source: 'MT5 · XAUUSDm', nature: 'TEMPS RÉEL' });
  }
}
const pos = (o: Partial<TrackedPosition> = {}): TrackedPosition => ({
  id: 'p1', instrument: 'XAUUSDc', symbol: 'XAUUSD', side: 'BUY', entry: 2650, stopLoss: 2640, takeProfit: 2680, volume: 0.02,
  status: 'ouverte', createdAt: 0, openedAt: null, note: '', proximityPct: 20, alerted: { sl: false, tp: false, slHit: false, tpHit: false }, ...o,
});

describe('positions suivies', () => {
  it('alerte d’approche du SL (≤ 20 % de la distance), puis SL atteint, sans répétition', () => {
    const store = new Store(join(dir, 'p.sqlite'));
    const feed = new FakeFeed();
    const sent: Notification[] = [];
    const svc = new PositionsService(store, feed, { notify: (n) => sent.push(n) });
    svc.start();
    svc.save(pos());
    expect(feed.wanted.get('positions')).toEqual(['XAUUSD']);
    feed.push(2645);   // 50 % restant : rien
    feed.push(2641.5); // 15 % restant : approche
    feed.push(2641.2); // déjà signalé
    feed.push(2639.9); // SL franchi
    expect(sent.map((n) => n.body.split('\n')[0])).toEqual([
      'Le prix approche du Stop Loss 2640 (prix 2641.5)', 'Stop Loss théorique atteint (2640) — prix 2639.9']);
    expect(sent.every((n) => n.body.includes('aucun ordre'))).toBe(true);
    svc.stop(); store.close();
  });
  it('SELL : TP atteint ; niveaux incohérents refusés', () => {
    const store = new Store(join(dir, 'q.sqlite'));
    const feed = new FakeFeed();
    const sent: Notification[] = [];
    const svc = new PositionsService(store, feed, { notify: (n) => sent.push(n) });
    svc.start();
    expect(() => svc.save(pos({ side: 'SELL' }))).toThrow(/au-dessus de l’entrée/);
    svc.save(pos({ side: 'SELL', stopLoss: 2660, takeProfit: 2620 }));
    feed.push(2619.5);
    expect(sent.at(-1)!.body).toContain('Take Profit théorique atteint (2620)');
    svc.stop(); store.close();
  });
  it('position préparée : pas surveillée ; clôture → trade dans le journal', () => {
    const store = new Store(join(dir, 'r.sqlite'));
    const feed = new FakeFeed();
    const sent: Notification[] = [];
    const svc = new PositionsService(store, feed, { notify: (n) => sent.push(n) });
    svc.start();
    svc.save(pos({ status: 'préparée' }));
    feed.push(2600);
    expect(sent).toHaveLength(0);
    const t = svc.close('p1', 2680, 60, 'USC', 'Order block', 'TP atteint');
    expect(t).toMatchObject({ symbol: 'XAUUSDc', side: 'BUY', entry: 2650, exit: 2680, result: 60, currency: 'USC', strategy: 'Order block' });
    expect(store.listTrades()).toHaveLength(1);
    expect(svc.list()[0].status).toBe('clôturée');
    expect(feed.wanted.get('positions')).toEqual([]);
    svc.stop(); store.close();
  });
});

describe('sauvegarde et restauration', () => {
  const dirs = (b: string) => ({ sounds: join(dir, b, 'sounds'), screenshots: join(dir, b, 'shots'), backups: join(dir, b, 'backups') });
  const crypto = { available: () => true, encrypt: (s: string) => new Uint8Array(Buffer.from(`chiffré:${s}`)) };

  it('aller-retour complet : tables, réglages de l’interface, fichiers ; copie de sécurité ; clés API exclues', () => {
    const A = new Store(join(dir, 'A.sqlite'));
    const dA = new DataService(A, dirs('A'), crypto);
    A.saveTrade({ id: 't1', symbol: 'XAUUSDc', side: 'BUY', entry: 2650, stopLoss: 2640, takeProfit: 2680, exit: 2680, volume: 0.02, openedAt: 1, closedAt: 2,
      result: 60, currency: 'USC', strategy: 'OB', comment: 'é', screenshots: [] });
    A.savePosition(pos());
    A.setSetting('feedMode', 'réel');
    dA.setApiKey('twelvedata', 'cle-secrete-123456');
    writeFileSync(join(dirs('A').sounds, 'Mon son.wav'), Buffer.from('RIFF....'));
    const backup = JSON.stringify(dA.buildBackup({ 'tradedesk:profiles': '{"x":1}' }, '0.1.0'));
    expect(backup).not.toContain('cle-secrete');

    const B = new Store(join(dir, 'B.sqlite'));
    const dB = new DataService(B, dirs('B'), crypto);
    B.saveTrade({ id: 'ancien', symbol: 'BTCUSDc', side: 'SELL', entry: 1, stopLoss: null, takeProfit: null, exit: null, volume: 1, openedAt: 1, closedAt: null,
      result: null, currency: 'USC', strategy: '', comment: '', screenshots: [] });
    const { backup: b, summary } = dB.inspect(backup);
    expect(summary).toMatch(/^1 trades, 1 positions, 0 alertes, 1 sons/);
    const r = dB.restore(b);
    expect(existsSync(r.safetyCopy)).toBe(true); // ancienne base copiée avant remplacement
    expect(B.listTrades().map((t) => t.id)).toEqual(['t1']);
    expect(B.listPositions()[0]).toMatchObject({ id: 'p1', entry: 2650 });
    expect(B.getSetting('feedMode', '')).toBe('réel');
    expect(r.ui).toEqual({ 'tradedesk:profiles': '{"x":1}' });
    expect(existsSync(join(dirs('B').sounds, 'Mon son.wav'))).toBe(true);
    // la copie de sécurité contient bien l'ancien trade
    const old = new Store(r.safetyCopy);
    expect(old.listTrades().map((t) => t.id)).toEqual(['ancien']);
    old.close(); A.close(); B.close();
  });
  it('fichier étranger, version future, table manquante : refus sans rien modifier', () => {
    const S = new Store(join(dir, 'S.sqlite'));
    const d = new DataService(S, dirs('S'), crypto);
    S.saveTrade({ id: 'garde', symbol: 'X', side: 'BUY', entry: 1, stopLoss: null, takeProfit: null, exit: null, volume: 1, openedAt: 1, closedAt: null, result: null, currency: 'USC', strategy: '', comment: '', screenshots: [] });
    expect(() => d.inspect('{"hello":1}')).toThrow(/pas une sauvegarde TRADE DESK/);
    expect(() => d.inspect(JSON.stringify({ format: 'tradedesk-backup', version: 99, tables: {}, ui: {}, files: {} }))).toThrow(/version plus récente/);
    const bad = d.inspect(JSON.stringify({ format: 'tradedesk-backup', version: 1, createdAt: '', tables: { trades: [] }, ui: {}, files: { sounds: {}, screenshots: {} } })).backup;
    expect(() => d.restore(bad)).toThrow(/table .* absente/);
    expect(S.listTrades().map((t) => t.id)).toEqual(['garde']); // transaction annulée : rien n'a changé
    S.close();
  });
  it('clés API : chiffrées, masquées, jamais en clair ; refus sans chiffrement', () => {
    const S = new Store(join(dir, 'K.sqlite'));
    new DataService(S, dirs('K'), crypto).setApiKey('twelvedata', 'abcdefgh1234');
    const d = new DataService(S, dirs('K'), crypto);
    expect(d.listApiKeys()).toEqual([expect.objectContaining({ provider: 'twelvedata', masked: '••••••••1234' })]);
    expect(Buffer.from(S.getApiKey('twelvedata')!).toString()).toBe('chiffré:abcdefgh1234');
    expect(() => new DataService(S, dirs('K'), { available: () => false, encrypt: () => new Uint8Array() }).setApiKey('x1', 'abcdefgh1234')).toThrow(/jamais en clair/);
    expect(() => d.setApiKey('Bad Name', 'abcdefgh1234')).toThrow();
    S.close();
  });
  it('captures : formats et chemins contrôlés', () => {
    const S = new Store(join(dir, 'I.sqlite'));
    const d = new DataService(S, dirs('I'), crypto);
    writeFileSync(join(dir, 'graph.png'), Buffer.from([137, 80, 78, 71]));
    const n = d.importScreenshot(join(dir, 'graph.png'));
    expect(d.readScreenshot(n).mime).toBe('image/png');
    writeFileSync(join(dir, 'x.exe'), 'MZ');
    expect(() => d.importScreenshot(join(dir, 'x.exe'))).toThrow(/Format/);
    expect(() => d.readScreenshot('../A.sqlite')).toThrow('capture introuvable');
    S.close();
  });
});

describe('validation IPC du journal et des positions', () => {
  it('champs nettoyés, valeurs invalides refusées', () => {
    const t = asTrade({ id: 't1', symbol: 'XAUUSDc', side: 'BUY', entry: 2650, volume: 0.02, openedAt: 1, closedAt: null, result: null,
      stopLoss: null, takeProfit: null, exit: null, screenshots: ['ok.png', '../../x.png'], hack: 1 });
    expect(t).not.toHaveProperty('hack');
    expect(t.screenshots).toEqual(['ok.png']);
    expect(() => asTrade({ id: 't1', symbol: 'X', side: 'ACHAT', entry: 1, volume: 1, openedAt: 1 })).toThrow('sens invalide');
    expect(() => asTrade({ id: 't1', symbol: 'X', side: 'BUY', entry: 'abc', volume: 1, openedAt: 1 })).toThrow('entrée invalide');
    const p = asPosition({ ...pos(), status: 'piratée', alerted: { sl: true } });
    expect(p.status).toBe('préparée');
    expect(p.alerted).toEqual({ sl: false, tp: false, slHit: false, tpHit: false });
  });
});
