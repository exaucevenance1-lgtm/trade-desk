/**
 * Service d'alertes de bout en bout avec une VRAIE base SQLite (fichier temporaire), des cotations simulées
 * et un notificateur factice ; persistance après fermeture ; bibliothèque de sons personnels ; validation IPC.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PriceAlert } from '../src/core/alerts';
import type { Quote } from '../src/core/feed';
import { AlertService, type Notification, type QuoteSource } from '../src/main/alerts-service';
import { Store } from '../src/main/db/database';
import { SoundLibrary } from '../src/main/sounds';
import { asAlert, isSound } from '../src/main/validate';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tradedesk-test-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

class FakeFeed implements QuoteSource {
  cb: ((q: Quote) => void) | null = null;
  wanted = new Map<string, string[]>();
  subscribe(_s: string[], cb: (q: Quote) => void) { this.cb = cb; return () => { this.cb = null; }; }
  setWanted(k: string, s: string[]) { this.wanted.set(k, s); }
  push(symbol: string, last: number, t: number) {
    this.cb?.({ symbol, bid: last, ask: last, last, open: last, high: last, low: last, prevClose: last, change: 0, changePct: 0,
      volume: null, time: t, source: 'MT5 · XAUUSDm', nature: 'TEMPS RÉEL' });
  }
}

const base = (o: Partial<PriceAlert>): PriceAlert => ({
  id: 'a1', symbol: 'XAUUSD', kind: 'above', level: 2650, sound: 'carillon', notify: ['windows', 'sound', 'app'], expiresAt: null,
  repeat: 'once', cooldownMin: 5, active: true, createdAt: 0, lastTriggeredAt: null, triggerCount: 0, ...o,
});

function setup(now = { t: Date.parse('2026-11-30T10:00:00Z') }) {
  const store = new Store(join(dir, 'td.sqlite'));
  const feed = new FakeFeed();
  const sent: Notification[] = [];
  const svc = new AlertService(store, feed, { notify: (n) => sent.push(n) }, () => now.t);
  svc.start();
  return { store, feed, sent, svc, now };
}

describe('service d’alertes (SQLite réelle)', () => {
  it('franchissement → notification Windows + son, historique enregistré, alerte désactivée', () => {
    const { store, feed, sent, svc } = setup();
    svc.upsert(base({}));
    expect(feed.wanted.get('alertes')).toEqual(['XAUUSD']); // surveillé même si l'interface n'affiche pas l'or
    feed.push('XAUUSD', 2640, 1);
    feed.push('XAUUSD', 2651.2, 2);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'Alerte XAUUSD', sound: 'carillon', windows: true });
    expect(sent[0].body).toContain('Déclencheur : 2650 · prix observé : 2651.2');
    const ev = svc.events();
    expect(ev[0]).toMatchObject({ symbol: 'XAUUSD', target: 2650, observed: 2651.2, source: 'MT5 · XAUUSDm', nature: 'TEMPS RÉEL' });
    expect(svc.list()[0].active).toBe(false);
    feed.push('XAUUSD', 2640, 3); feed.push('XAUUSD', 2660, 4);
    expect(sent).toHaveLength(1); // « une fois » : pas de second déclenchement
    svc.stop(); store.close();
  });

  it('sans le mode « son » : notification silencieuse', () => {
    const { store, feed, sent, svc } = setup();
    svc.upsert(base({ notify: ['windows'] }));
    feed.push('XAUUSD', 2640, 1); feed.push('XAUUSD', 2660, 2);
    expect(sent[0].sound).toBeNull();
    svc.stop(); store.close();
  });

  it('répétition : délai minimal respecté', () => {
    const { store, feed, sent, svc, now } = setup();
    svc.upsert(base({ repeat: 'repeat', cooldownMin: 5 }));
    feed.push('XAUUSD', 2640, 1); feed.push('XAUUSD', 2660, 2);
    now.t += 60e3; feed.push('XAUUSD', 2640, 3); feed.push('XAUUSD', 2660, 4); // 1 min plus tard : ignoré
    now.t += 5 * 60e3; feed.push('XAUUSD', 2640, 5); feed.push('XAUUSD', 2660, 6);
    expect(sent).toHaveLength(2);
    svc.stop(); store.close();
  });

  it('expiration : désactivée et notée dans l’historique', () => {
    const { store, svc, now } = setup();
    svc.upsert(base({ expiresAt: now.t + 60e3 }));
    now.t += 2 * 60e3;
    svc.tick();
    expect(svc.list()[0].active).toBe(false);
    expect(svc.events()[0].message).toContain('expirée');
    svc.stop(); store.close();
  });

  it('saisie invalide refusée', () => {
    const { store, svc } = setup();
    expect(() => svc.upsert(base({ kind: 'zone', low: 10, high: 5 }))).toThrow(/inférieure/);
    svc.stop(); store.close();
  });

  it('persistance : alertes, historique et règles relus après fermeture (fermeture brutale simulée)', () => {
    const a = setup();
    a.svc.upsert(base({ id: 'keep' }));
    a.feed.push('XAUUSD', 2640, 1); a.feed.push('XAUUSD', 2660, 2);
    a.svc.saveSessionRule({ id: 'FX-LON-open', marketId: 'FX-LON', event: 'open', minutesBefore: [15, 60, 15], sound: 'bip', enabled: true });
    a.svc.stop(); // pas de fermeture propre de la base : le mode WAL doit suffire
    const b = setup();
    expect(b.svc.list().map((x) => x.id)).toEqual(['keep']);
    expect(b.svc.events()).toHaveLength(1);
    expect(b.svc.sessionRules().find((r) => r.id === 'FX-LON-open')).toMatchObject({ enabled: true, minutesBefore: [60, 15], sound: 'bip' });
    b.svc.stop(); b.store.close(); a.store.close();
  });

  it('rappel de session envoyé une seule fois, même après redémarrage', () => {
    const now = { t: Date.parse('2026-11-30T13:59:00Z') }; // NYSE ouvre à 14:30 UTC → rappel 30 min = 14:00
    const a = setup(now);
    a.svc.saveSessionRule({ id: 'nyse', marketId: 'NYSE', event: 'open', minutesBefore: [30], sound: 'carillon', enabled: true });
    now.t = Date.parse('2026-11-30T14:00:10Z');
    a.svc.tick();
    expect(a.sent.map((s) => s.body)).toEqual([expect.stringContaining('New York Stock Exchange ouvre dans 30 min')]);
    a.svc.stop();
    const b = setup(now);
    b.svc.tick();
    expect(b.sent).toHaveLength(0); // déjà envoyé : jamais deux fois
    b.svc.stop(); a.store.close(); b.store.close();
  });

  it('règles de session : délais invalides refusés', () => {
    const { store, svc } = setup();
    expect(() => svc.saveSessionRule({ id: 'x', marketId: 'NYSE', event: 'open', minutesBefore: [0], sound: 'bip', enabled: true })).toThrow();
    expect(() => svc.saveSessionRule({ id: 'x', marketId: 'INCONNU', event: 'open', minutesBefore: [5], sound: 'bip', enabled: true })).toThrow();
    svc.stop(); store.close();
  });
});

describe('sons personnels', () => {
  const wav = (p: string, bytes = 64) => { writeFileSync(p, Buffer.alloc(bytes, 1)); return p; };

  it('import, nom nettoyé, doublons numérotés, lecture, suppression', () => {
    const lib = new SoundLibrary(join(dir, 'sounds'));
    const s1 = lib.import(wav(join(dir, 'Mon Alerte été!.wav')));
    expect(s1.id).toBe('perso:Mon Alerte ete.wav');
    const s2 = lib.import(wav(join(dir, 'Mon Alerte été!.wav')));
    expect(s2.id).toBe('perso:Mon Alerte ete 2.wav');
    expect(lib.list()).toHaveLength(2);
    expect(lib.read(s1.id).byteLength).toBe(64);
    lib.remove(s1.id);
    expect(lib.list().map((s) => s.id)).toEqual([s2.id]);
    expect(isSound(s2.id)).toBe(true);
  });
  it('formats et tailles refusés', () => {
    const lib = new SoundLibrary(join(dir, 'sounds'));
    expect(() => lib.import(wav(join(dir, 'virus.exe')))).toThrow(/Format non pris en charge/);
    expect(() => lib.import(wav(join(dir, 'long.mp3'), 4 * 1024 * 1024))).toThrow(/trop lourd/);
  });
  it('sécurité : impossible de lire un fichier hors de la bibliothèque', () => {
    const lib = new SoundLibrary(join(dir, 'sounds'));
    wav(join(dir, 'secret.wav'));
    expect(() => lib.read('perso:../secret.wav')).toThrow('son introuvable');
    expect(() => lib.read('C:/Windows/win.ini')).toThrow('son introuvable');
    expect(isSound('perso:../secret.wav')).toBe(false);
  });
});

describe('validation IPC des alertes', () => {
  it('champs inconnus supprimés, son inconnu remplacé, symbole vérifié', () => {
    const a = asAlert({ ...base({}), sound: 'inconnu', evil: '<script>', createdAt: 99, triggerCount: 5 });
    expect(a).not.toHaveProperty('evil');
    expect(a.sound).toBe('carillon');
    expect(a.createdAt).toBe(0); // fixés par le service, jamais par l'interface
    expect(a.triggerCount).toBe(0);
    expect(() => asAlert({ ...base({}), symbol: '../../x' })).toThrow('symbole invalide');
    expect(() => asAlert({ ...base({}), kind: 'ordre' })).toThrow();
  });
});
