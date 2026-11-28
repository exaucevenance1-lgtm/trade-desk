/**
 * Mises à jour : vérifie les GitHub Releases du dépôt (fichier latest.yml publié par le workflow).
 * Rien n'est téléchargé sans l'accord de l'utilisateur ; l'installation se fait au redémarrage qu'il déclenche.
 * Actif seulement dans la version installée (pas en développement, pas dans la version portable).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import electronUpdater from 'electron-updater';

export type UpdateState = 'indisponible' | 'inactif' | 'recherche' | 'à jour' | 'disponible' | 'téléchargement' | 'prête' | 'erreur';
export interface UpdateStatus { state: UpdateState; current: string; latest: string | null; progress: number | null; message: string | null; notes: string | null }

export class Updater {
  private status: UpdateStatus = { state: 'inactif', current: app.getVersion(), latest: null, progress: null, message: null, notes: null };
  private listeners = new Set<(s: UpdateStatus) => void>();
  private enabled: boolean;
  private timer: NodeJS.Timeout | null = null;

  constructor(private notify: (title: string, body: string) => void, disabled = false) {
    const portable = !!process.env.PORTABLE_EXECUTABLE_DIR;
    // app-update.yml n'existe que dans les versions publiées par le workflow GitHub (pas dans une construction locale)
    const channel = app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'));
    this.enabled = app.isPackaged && !portable && channel && !disabled;
    if (!this.enabled) {
      this.status = { ...this.status, state: 'indisponible',
        message: portable ? 'Version portable : téléchargez la nouvelle version sur la page GitHub Releases.'
          : !app.isPackaged ? 'Mises à jour disponibles uniquement dans la version installée (.exe).'
          : !channel ? 'Construction locale : pas de canal de mise à jour. Les versions publiées sur GitHub se mettent à jour automatiquement.'
          : 'Mises à jour désactivées.' };
      return;
    }
    const u = electronUpdater.autoUpdater;
    u.autoDownload = false;
    u.autoInstallOnAppQuit = false;
    u.on('checking-for-update', () => this.set({ state: 'recherche', message: null }));
    u.on('update-not-available', () => this.set({ state: 'à jour', message: null }));
    u.on('update-available', (i) => {
      const notes = typeof i.releaseNotes === 'string' ? i.releaseNotes.replace(/<[^>]+>/g, '').slice(0, 2000) : null;
      this.set({ state: 'disponible', latest: i.version, notes });
      this.notify('Mise à jour de TRADE DESK disponible', `Version ${i.version} — Paramètres → Mises à jour pour l’installer.`);
    });
    u.on('download-progress', (p) => this.set({ state: 'téléchargement', progress: Math.round(p.percent) }));
    u.on('update-downloaded', () => this.set({ state: 'prête', progress: 100, message: 'Redémarrez pour installer la nouvelle version.' }));
    u.on('error', (e) => this.set({ state: 'erreur', message: `Vérification impossible : ${String(e?.message ?? e).split('\n')[0]}` }));
  }

  start() {
    if (!this.enabled) return;
    setTimeout(() => void this.check(), 30000);
    this.timer = setInterval(() => void this.check(), 6 * 3600e3);
  }
  stop() { if (this.timer) clearInterval(this.timer); }

  private set(p: Partial<UpdateStatus>) { this.status = { ...this.status, ...p }; this.listeners.forEach((l) => l(this.status)); }
  onChange(l: (s: UpdateStatus) => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  get() { return this.status; }

  async check() {
    if (!this.enabled) return this.status;
    try { await electronUpdater.autoUpdater.checkForUpdates(); } catch (e) { this.set({ state: 'erreur', message: `Vérification impossible : ${(e as Error).message.split('\n')[0]}` }); }
    return this.status;
  }
  async download() {
    if (!this.enabled || this.status.state !== 'disponible') return this.status;
    this.set({ state: 'téléchargement', progress: 0 });
    try { await electronUpdater.autoUpdater.downloadUpdate(); } catch (e) { this.set({ state: 'erreur', message: (e as Error).message.split('\n')[0] }); }
    return this.status;
  }
  install(beforeQuit: () => void) {
    if (this.status.state !== 'prête') return;
    beforeQuit();
    electronUpdater.autoUpdater.quitAndInstall(false, true);
  }
}
