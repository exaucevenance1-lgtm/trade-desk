/**
 * Base locale SQLite (module `node:sqlite` intégré à Electron : aucun module natif à compiler).
 * Mode WAL + synchronous=NORMAL : une fermeture brutale ne corrompt pas la base et ne perd au plus
 * que la dernière transaction. Les migrations sont numérotées et appliquées une seule fois.
 */
import { DatabaseSync } from 'node:sqlite';
import type { PriceAlert, Trigger } from '../../core/alerts';
import type { EconEvent, EventRule } from '../../core/calendar';
import type { Trade } from '../../core/journal';
import type { SessionRule } from '../../core/sessionAlerts';

const MIGRATIONS: string[] = [
  // 1 : alertes de prix, historique des déclenchements, règles de session, réglages
  `CREATE TABLE price_alerts (id TEXT PRIMARY KEY, data TEXT NOT NULL, active INTEGER NOT NULL, created_at INTEGER NOT NULL);
   CREATE TABLE alert_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT, alert_id TEXT, kind TEXT NOT NULL, symbol TEXT NOT NULL, message TEXT NOT NULL,
     target REAL, observed REAL, time INTEGER NOT NULL, source TEXT, nature TEXT, created_at INTEGER NOT NULL);
   CREATE INDEX alert_events_time ON alert_events(time DESC);
   CREATE TABLE session_rules (id TEXT PRIMARY KEY, data TEXT NOT NULL);
   CREATE TABLE session_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // 2 : journal, positions suivies, calendrier économique (cache cumulatif), rappels d'événements, clés API chiffrées
  `CREATE TABLE trades (id TEXT PRIMARY KEY, data TEXT NOT NULL, closed_at INTEGER, opened_at INTEGER NOT NULL);
   CREATE INDEX trades_closed ON trades(closed_at);
   CREATE TABLE positions (id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
   CREATE TABLE calendar_events (id TEXT PRIMARY KEY, time INTEGER NOT NULL, data TEXT NOT NULL, fetched_at INTEGER NOT NULL);
   CREATE INDEX calendar_time ON calendar_events(time);
   CREATE TABLE event_rules (id TEXT PRIMARY KEY, data TEXT NOT NULL);
   CREATE TABLE api_keys (provider TEXT PRIMARY KEY, encrypted BLOB NOT NULL, last4 TEXT NOT NULL, updated_at INTEGER NOT NULL);`,
];

/** Position suivie (préparée ou saisie à la main) — jamais un ordre envoyé au courtier. */
export interface TrackedPosition {
  id: string;
  instrument: string; // fiche de calcul (XAUUSDc…)
  symbol: string; // symbole de cotation (XAUUSD…)
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  takeProfit: number | null;
  volume: number;
  status: 'préparée' | 'ouverte' | 'clôturée';
  createdAt: number;
  openedAt: number | null;
  note: string;
  /** Alerte quand il reste moins de X % de la distance initiale jusqu'au SL ou au TP. */
  proximityPct: number;
  alerted: { sl: boolean; tp: boolean; slHit: boolean; tpHit: boolean };
}

/** Tables sauvegardées / restaurées (les clés API chiffrées en sont exclues : liées à la session Windows). */
export const BACKUP_TABLES = ['price_alerts', 'alert_events', 'session_rules', 'settings', 'trades', 'positions', 'calendar_events', 'event_rules'] as const;

export interface AlertEvent {
  id: number;
  alertId: string | null;
  kind: string;
  symbol: string;
  message: string;
  target: number | null;
  observed: number | null;
  time: number;
  source: string | null;
  nature: string | null;
}

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    this.migrate();
  }

  private migrate() {
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
    const row = this.db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number | null };
    let v = row?.v ?? 0;
    while (v < MIGRATIONS.length) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(v + 1);
      });
      v++;
    }
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  close() { this.db.close(); }

  // ---------- alertes ----------
  listAlerts(): PriceAlert[] {
    return (this.db.prepare('SELECT data FROM price_alerts ORDER BY created_at').all() as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  saveAlert(a: PriceAlert) {
    this.db.prepare('INSERT INTO price_alerts (id, data, active, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, active = excluded.active')
      .run(a.id, JSON.stringify(a), a.active ? 1 : 0, a.createdAt);
  }
  deleteAlert(id: string) { this.db.prepare('DELETE FROM price_alerts WHERE id = ?').run(id); }

  // ---------- historique ----------
  addEvent(t: Omit<Trigger, 'alertId'> & { alertId: string | null }): AlertEvent {
    const r = this.db.prepare(`INSERT INTO alert_events (alert_id, kind, symbol, message, target, observed, time, source, nature, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(t.alertId, t.kind, t.symbol, t.message, t.target, t.observed, t.time, t.source, t.nature, Date.now());
    return { id: Number(r.lastInsertRowid), alertId: t.alertId, kind: t.kind, symbol: t.symbol, message: t.message,
      target: t.target, observed: t.observed, time: t.time, source: t.source, nature: t.nature };
  }
  listEvents(limit = 200): AlertEvent[] {
    return (this.db.prepare(`SELECT id, alert_id AS alertId, kind, symbol, message, target, observed, time, source, nature
      FROM alert_events ORDER BY time DESC, id DESC LIMIT ?`).all(limit) as unknown as AlertEvent[]);
  }
  clearEvents() { this.db.exec('DELETE FROM alert_events'); }

  // ---------- sessions ----------
  listSessionRules(): SessionRule[] {
    return (this.db.prepare('SELECT data FROM session_rules').all() as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  saveSessionRule(r: SessionRule) {
    this.db.prepare('INSERT INTO session_rules (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(r.id, JSON.stringify(r));
  }
  deleteSessionRule(id: string) { this.db.prepare('DELETE FROM session_rules WHERE id = ?').run(id); }
  /** Marque un rappel comme envoyé ; renvoie false s'il l'avait déjà été (jamais deux fois le même). */
  markSent(key: string): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO session_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now());
    this.db.prepare('DELETE FROM session_sent WHERE sent_at < ?').run(Date.now() - 14 * 86400e3);
    return r.changes > 0;
  }

  // ---------- journal ----------
  listTrades(): Trade[] {
    return (this.db.prepare('SELECT data FROM trades ORDER BY COALESCE(closed_at, opened_at) DESC').all() as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  saveTrade(t: Trade) {
    this.db.prepare('INSERT INTO trades (id, data, closed_at, opened_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, closed_at = excluded.closed_at, opened_at = excluded.opened_at')
      .run(t.id, JSON.stringify(t), t.closedAt, t.openedAt);
  }
  deleteTrade(id: string) { this.db.prepare('DELETE FROM trades WHERE id = ?').run(id); }

  // ---------- positions ----------
  listPositions(): TrackedPosition[] {
    return (this.db.prepare('SELECT data FROM positions ORDER BY created_at DESC').all() as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  savePosition(p: TrackedPosition) {
    this.db.prepare('INSERT INTO positions (id, data, status, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, status = excluded.status')
      .run(p.id, JSON.stringify(p), p.status, p.createdAt);
  }
  deletePosition(id: string) { this.db.prepare('DELETE FROM positions WHERE id = ?').run(id); }

  // ---------- calendrier ----------
  upsertEvents(ev: EconEvent[], fetchedAt: number) {
    this.tx(() => {
      const st = this.db.prepare('INSERT INTO calendar_events (id, time, data, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, time = excluded.time, fetched_at = excluded.fetched_at');
      for (const e of ev) st.run(e.id, e.time, JSON.stringify(e), fetchedAt);
    });
  }
  listEventsBetween(from: number, to: number): EconEvent[] {
    return (this.db.prepare('SELECT data FROM calendar_events WHERE time >= ? AND time <= ? ORDER BY time').all(from, to) as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  listEventRules(): EventRule[] {
    return (this.db.prepare('SELECT data FROM event_rules').all() as { data: string }[]).map((r) => JSON.parse(r.data));
  }
  saveEventRule(r: EventRule) {
    this.db.prepare('INSERT INTO event_rules (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(r.id, JSON.stringify(r));
  }
  deleteEventRule(id: string) { this.db.prepare('DELETE FROM event_rules WHERE id = ?').run(id); }

  // ---------- clés API (déjà chiffrées par l'appelant) ----------
  listApiKeys(): { provider: string; last4: string; updatedAt: number }[] {
    return this.db.prepare('SELECT provider, last4, updated_at AS updatedAt FROM api_keys ORDER BY provider').all() as never;
  }
  getApiKey(provider: string): Uint8Array | null {
    const r = this.db.prepare('SELECT encrypted FROM api_keys WHERE provider = ?').get(provider) as { encrypted: Uint8Array } | undefined;
    return r?.encrypted ?? null;
  }
  setApiKey(provider: string, encrypted: Uint8Array, last4: string) {
    this.db.prepare('INSERT INTO api_keys (provider, encrypted, last4, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET encrypted = excluded.encrypted, last4 = excluded.last4, updated_at = excluded.updated_at')
      .run(provider, encrypted, last4, Date.now());
  }
  deleteApiKey(provider: string) { this.db.prepare('DELETE FROM api_keys WHERE provider = ?').run(provider); }

  // ---------- sauvegarde / restauration ----------
  dumpTables(): Record<string, Record<string, unknown>[]> {
    return Object.fromEntries(BACKUP_TABLES.map((t) => [t, this.db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]]));
  }
  /** Remplace le contenu des tables sauvegardées, en une seule transaction (tout ou rien). */
  restoreTables(data: Record<string, Record<string, unknown>[]>) {
    this.tx(() => {
      for (const t of BACKUP_TABLES) {
        const rows = data[t];
        if (!Array.isArray(rows)) throw new Error(`sauvegarde incomplète : table ${t} absente`);
        const cols = (this.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
        this.db.exec(`DELETE FROM ${t}`);
        const st = this.db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
        for (const r of rows) st.run(...cols.map((c) => (r[c] ?? null) as never));
      }
    });
  }
  /** Copie cohérente de la base (fichier unique) — pour une copie de sécurité avant restauration. */
  snapshot(path: string) { this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`); }

  // ---------- réglages ----------
  getSetting<T>(key: string, fallback: T): T {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (!r) return fallback;
    try { return JSON.parse(r.value) as T; } catch { return fallback; }
  }
  setSetting(key: string, value: unknown) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }
}
