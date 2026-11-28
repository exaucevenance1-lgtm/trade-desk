/**
 * Données de l'utilisateur : captures d'écran du journal, sauvegarde / restauration complète, export de fichiers,
 * clés API chiffrées. Les boîtes de dialogue et le chiffrement sont injectés (testable sans Electron).
 *
 * Sauvegarde = un fichier JSON « .tdbackup » : tables SQLite (hors clés API), réglages de l'interface,
 * sons personnels et captures (en base64). Avant toute restauration, une copie de la base actuelle est faite.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Store } from './db/database';

export const BACKUP_FORMAT = 'tradedesk-backup';
export const BACKUP_VERSION = 1;
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_IMG = 10 * 1024 * 1024;
const SAFE_NAME = /^[A-Za-z0-9 _.-]{1,80}$/;

export interface Crypto { available(): boolean; encrypt(s: string): Uint8Array }

export interface Backup {
  format: string;
  version: number;
  appVersion: string;
  createdAt: string;
  tables: Record<string, Record<string, unknown>[]>;
  ui: Record<string, string>;
  files: { sounds: Record<string, string>; screenshots: Record<string, string> };
}

export class DataService {
  constructor(private store: Store, private dirs: { sounds: string; screenshots: string; backups: string }, private crypto: Crypto) {
    Object.values(dirs).forEach((d) => mkdirSync(d, { recursive: true }));
  }

  // ---------- captures d'écran ----------
  importScreenshot(src: string): string {
    const ext = extname(src).toLowerCase();
    if (!IMG_EXT.includes(ext)) throw new Error(`Format d'image non pris en charge (${ext}). Formats : PNG, JPG, WEBP.`);
    if (statSync(src).size > MAX_IMG) throw new Error('Image trop lourde : 10 Mo au maximum.');
    const name = `${Date.now().toString(36)}-${basename(src, ext).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30) || 'capture'}${ext}`;
    writeFileSync(join(this.dirs.screenshots, name), readFileSync(src));
    return name;
  }
  readScreenshot(name: string): { mime: string; data: Uint8Array } {
    if (!SAFE_NAME.test(name) || name.includes('..') || !existsSync(join(this.dirs.screenshots, name))) throw new Error('capture introuvable');
    const ext = extname(name).toLowerCase();
    return { mime: ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg', data: new Uint8Array(readFileSync(join(this.dirs.screenshots, name))) };
  }
  deleteScreenshot(name: string) {
    if (SAFE_NAME.test(name) && !name.includes('..') && existsSync(join(this.dirs.screenshots, name))) unlinkSync(join(this.dirs.screenshots, name));
  }

  // ---------- sauvegarde ----------
  private readDir(dir: string) {
    return Object.fromEntries(readdirSync(dir).filter((f) => SAFE_NAME.test(f)).map((f) => [f, readFileSync(join(dir, f)).toString('base64')]));
  }

  buildBackup(ui: Record<string, string>, appVersion: string): Backup {
    return {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, appVersion, createdAt: new Date().toISOString(),
      tables: this.store.dumpTables(), ui,
      files: { sounds: this.readDir(this.dirs.sounds), screenshots: this.readDir(this.dirs.screenshots) },
    };
  }

  /** Vérifie une sauvegarde sans rien modifier ; renvoie un résumé lisible. */
  inspect(text: string): { backup: Backup; summary: string } {
    let b: Backup;
    try { b = JSON.parse(text); } catch { throw new Error('Fichier illisible : ce n’est pas une sauvegarde TRADE DESK.'); }
    if (b?.format !== BACKUP_FORMAT) throw new Error('Ce fichier n’est pas une sauvegarde TRADE DESK.');
    if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error('Sauvegarde créée par une version plus récente de TRADE DESK : mettez l’application à jour.');
    if (!b.tables || typeof b.tables !== 'object' || !b.ui || typeof b.ui !== 'object' || !b.files) throw new Error('Sauvegarde incomplète.');
    const n = (t: string) => (Array.isArray(b.tables[t]) ? b.tables[t].length : 0);
    return { backup: b, summary: `${n('trades')} trades, ${n('positions')} positions, ${n('price_alerts')} alertes, ${Object.keys(b.files.sounds ?? {}).length} sons, ${Object.keys(b.files.screenshots ?? {}).length} captures — créée le ${new Date(b.createdAt).toLocaleString('fr-FR')}` };
  }

  /** Restaure : copie de sécurité de la base, puis remplacement des tables et des fichiers. Renvoie l'état de l'interface. */
  restore(b: Backup): { ui: Record<string, string>; safetyCopy: string } {
    const safetyCopy = join(this.dirs.backups, `avant-restauration-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
    this.store.snapshot(safetyCopy);
    this.store.restoreTables(b.tables);
    for (const [kind, dir] of [['sounds', this.dirs.sounds], ['screenshots', this.dirs.screenshots]] as const) {
      for (const [name, b64] of Object.entries(b.files[kind] ?? {})) {
        if (SAFE_NAME.test(name) && !name.includes('..') && typeof b64 === 'string') writeFileSync(join(dir, name), Buffer.from(b64, 'base64'));
      }
    }
    const ui = Object.fromEntries(Object.entries(b.ui).filter(([k, v]) => k.startsWith('tradedesk:') && typeof v === 'string'));
    return { ui, safetyCopy };
  }

  // ---------- clés API ----------
  setApiKey(provider: string, key: string) {
    if (!/^[a-z0-9-]{2,30}$/.test(provider)) throw new Error('Nom de fournisseur invalide (minuscules, chiffres, tirets).');
    const k = key.trim();
    if (k.length < 8 || k.length > 512 || /\s/.test(k)) throw new Error('Clé invalide (8 à 512 caractères, sans espace).');
    if (!this.crypto.available()) throw new Error('Chiffrement Windows indisponible : la clé n’est pas enregistrée (jamais en clair).');
    this.store.setApiKey(provider, this.crypto.encrypt(k), k.slice(-4));
  }
  listApiKeys() { return this.store.listApiKeys().map((k) => ({ ...k, masked: `••••••••${k.last4}` })); }
  deleteApiKey(provider: string) { this.store.deleteApiKey(provider); }
}
