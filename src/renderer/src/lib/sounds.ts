/**
 * Sons d'alerte synthétisés avec Web Audio (aucun fichier audio, aucune licence) : chaque son est une
 * courte séquence de notes. Le son joué en dernier est noté dans `window.__tdLastSound` (tests automatisés).
 */
import { client } from '../data/client';

declare global { interface Window { __tdLastSound?: { name: string; at: number } } }

export const SOUNDS: { id: string; label: string }[] = [
  { id: 'carillon', label: 'Carillon' },
  { id: 'bip', label: 'Bip double' },
  { id: 'alarme', label: 'Alarme' },
  { id: 'cloche', label: 'Cloche' },
  { id: 'doux', label: 'Doux' },
  { id: 'aucun', label: 'Aucun son' },
];

type Note = { f: number; t: number; d: number; type?: OscillatorType; g?: number };
const PATTERNS: Record<string, Note[]> = {
  carillon: [{ f: 880, t: 0, d: 0.35 }, { f: 1108.7, t: 0.14, d: 0.35 }, { f: 1318.5, t: 0.28, d: 0.6 }],
  bip: [{ f: 1000, t: 0, d: 0.12, type: 'square', g: 0.12 }, { f: 1000, t: 0.2, d: 0.12, type: 'square', g: 0.12 }],
  alarme: Array.from({ length: 6 }, (_, i) => ({ f: i % 2 ? 660 : 990, t: i * 0.16, d: 0.15, type: 'sawtooth' as OscillatorType, g: 0.1 })),
  cloche: [{ f: 523.3, t: 0, d: 1.4 }, { f: 1046.5, t: 0, d: 0.9, g: 0.12 }, { f: 1568, t: 0, d: 0.5, g: 0.06 }],
  doux: [{ f: 659.3, t: 0, d: 0.5, g: 0.18 }, { f: 784, t: 0.18, d: 0.6, g: 0.15 }],
};

let ctx: AudioContext | null = null;

const decoded = new Map<string, Promise<AudioBuffer>>();
export const isCustomSound = (id: string) => id.startsWith('perso:');
/** Oublie un son personnel décodé (après suppression ou remplacement). */
export const forgetSound = (id: string) => decoded.delete(id);

/** Joue un son personnel ; en cas d'échec (fichier supprimé ou illisible), joue le carillon. */
async function playCustom(id: string, volume: number) {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  try {
    if (!decoded.has(id)) {
      decoded.set(id, client.sounds.read(id).then((bytes) => ctx!.decodeAudioData(bytes.slice().buffer as ArrayBuffer)));
    }
    const buf = await decoded.get(id)!;
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = volume;
    src.connect(g).connect(ctx.destination);
    src.start();
    // un son d'alerte reste court : arrêt automatique après 8 s
    src.stop(ctx.currentTime + Math.min(buf.duration, 8));
    window.__tdLastSound = { name: id, at: Date.now() };
  } catch {
    decoded.delete(id);
    await playSound('carillon', volume);
  }
}

export async function playSound(name: string, volume = 0.8): Promise<void> {
  if (isCustomSound(name)) return playCustom(name, volume);
  const notes = PATTERNS[name];
  if (!notes) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const t0 = ctx.currentTime + 0.02;
  for (const n of notes) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = n.type ?? 'sine';
    o.frequency.value = n.f;
    const peak = (n.g ?? 0.25) * volume;
    g.gain.setValueAtTime(0.0001, t0 + n.t);
    g.gain.exponentialRampToValueAtTime(peak, t0 + n.t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.t + n.d);
    o.connect(g).connect(ctx.destination);
    o.start(t0 + n.t);
    o.stop(t0 + n.t + n.d + 0.05);
  }
  window.__tdLastSound = { name, at: Date.now() };
}
