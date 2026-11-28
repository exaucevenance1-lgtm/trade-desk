/**
 * Sons personnels : fichiers audio choisis par l'utilisateur, copiés dans le dossier de données
 * (`<userData>/sounds`). L'interface ne reçoit jamais de chemin : seulement un identifiant « perso:<nom> »
 * et, pour la lecture, le contenu du fichier (décodé par Web Audio).
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

export const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'];
export const MAX_SOUND_BYTES = 3 * 1024 * 1024;
const PREFIX = 'perso:';

export interface SoundEntry { id: string; label: string; bytes: number }

export class SoundLibrary {
  constructor(private dir: string) { mkdirSync(dir, { recursive: true }); }

  list(): SoundEntry[] {
    return readdirSync(this.dir).filter((f) => AUDIO_EXT.includes(extname(f).toLowerCase())).sort()
      .map((f) => ({ id: PREFIX + f, label: basename(f, extname(f)), bytes: statSync(join(this.dir, f)).size }));
  }

  has(id: string) { return this.resolve(id) !== null; }

  /** Chemin d'un son existant ; null pour tout identifiant inconnu (aucun chemin fourni par l'interface n'est utilisé). */
  private resolve(id: string): string | null {
    if (!id.startsWith(PREFIX)) return null;
    const name = id.slice(PREFIX.length);
    return this.list().some((s) => s.id === id) ? join(this.dir, name) : null;
  }

  /** Copie un fichier audio choisi dans la boîte de dialogue Windows. */
  import(src: string): SoundEntry {
    const ext = extname(src).toLowerCase();
    if (!AUDIO_EXT.includes(ext)) throw new Error(`Format non pris en charge (${ext || 'aucune extension'}). Formats acceptés : ${AUDIO_EXT.join(', ')}.`);
    const size = statSync(src).size;
    if (size > MAX_SOUND_BYTES) throw new Error(`Fichier trop lourd (${(size / 1048576).toFixed(1)} Mo) : 3 Mo au maximum pour un son d'alerte.`);
    const clean = basename(src, ext).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 40) || 'son';
    let name = clean + ext, i = 2;
    while (existsSync(join(this.dir, name))) name = `${clean} ${i++}${ext}`;
    copyFileSync(src, join(this.dir, name));
    return { id: PREFIX + name, label: basename(name, ext), bytes: size };
  }

  read(id: string): Uint8Array {
    const p = this.resolve(id);
    if (!p) throw new Error('son introuvable');
    return new Uint8Array(readFileSync(p));
  }

  remove(id: string) {
    const p = this.resolve(id);
    if (p) unlinkSync(p);
  }
}
