/** Validation stricte de tout ce qui arrive du renderer par IPC (jamais de confiance implicite). */
import type { AlertKind, NotifyMode, PriceAlert } from '../core/alerts';
import { TIMEFRAMES, type Timeframe } from '../core/feed';
import type { SessionRule } from '../core/sessionAlerts';

const SYMBOL_RE = /^[A-Za-z0-9._\-=^]{1,20}$/;

export function asSymbol(x: unknown): string {
  if (typeof x !== 'string' || !SYMBOL_RE.test(x)) throw new Error('symbole invalide');
  return x;
}

export function asSymbols(x: unknown): string[] {
  if (!Array.isArray(x) || x.length > 200) throw new Error('liste de symboles invalide');
  return [...new Set(x.map(asSymbol))];
}

export function asTimeframe(x: unknown): Timeframe {
  if (typeof x !== 'string' || !TIMEFRAMES.some((t) => t.id === x)) throw new Error('unité de temps invalide');
  return x as Timeframe;
}

export function asLimit(x: unknown, max = 5000): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > max) throw new Error('nombre de bougies invalide');
  return x;
}

// ---------- alertes ----------

const KINDS: AlertKind[] = ['touch', 'above', 'below', 'zone', 'change', 'volatility'];
const NOTIFY: NotifyMode[] = ['windows', 'sound', 'app'];
export const SOUNDS = ['carillon', 'bip', 'alarme', 'cloche', 'doux', 'aucun'];
/** Son intégré, ou son personnel importé (le fichier est vérifié à la lecture). */
export const isSound = (x: unknown): x is string => typeof x === 'string' && (SOUNDS.includes(x) || /^perso:[A-Za-z0-9 _-]{1,48}\.(mp3|wav|ogg|m4a|aac|flac)$/.test(x));
const optNum = (x: unknown, name: string) => {
  if (x === undefined || x === null) return undefined;
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${name} invalide`);
  return x;
};
const str = (x: unknown, name: string, max = 80) => {
  if (typeof x !== 'string' || x.length > max) throw new Error(`${name} invalide`);
  return x;
};

/** Reconstruit une alerte champ par champ : rien d'autre que les champs connus n'est conservé. */
export function asAlert(x: unknown): PriceAlert {
  if (!x || typeof x !== 'object') throw new Error('alerte invalide');
  const a = x as Record<string, unknown>;
  const kind = a.kind as AlertKind;
  if (!KINDS.includes(kind)) throw new Error("type d'alerte invalide");
  const notify = Array.isArray(a.notify) ? (a.notify.filter((n) => NOTIFY.includes(n as NotifyMode)) as NotifyMode[]) : [];
  const sound = isSound(a.sound) ? a.sound : 'carillon';
  const direction = a.direction === 'up' || a.direction === 'down' ? a.direction : 'both';
  return {
    id: str(a.id, 'identifiant', 64), symbol: asSymbol(a.symbol), kind,
    level: optNum(a.level, 'niveau'), low: optNum(a.low, 'borne basse'), high: optNum(a.high, 'borne haute'),
    pct: optNum(a.pct, 'pourcentage'), direction, windowMin: optNum(a.windowMin, 'fenêtre'),
    sound, notify, expiresAt: optNum(a.expiresAt, 'expiration') ?? null,
    repeat: a.repeat === 'repeat' ? 'repeat' : 'once', cooldownMin: optNum(a.cooldownMin, 'délai') ?? 5,
    active: a.active !== false, note: a.note === undefined ? undefined : str(a.note, 'note', 200),
    createdAt: 0, lastTriggeredAt: null, triggerCount: 0,
  };
}

export function asSessionRule(x: unknown): SessionRule {
  if (!x || typeof x !== 'object') throw new Error('règle invalide');
  const r = x as Record<string, unknown>;
  if (r.event !== 'open' && r.event !== 'close') throw new Error('événement invalide');
  if (!Array.isArray(r.minutesBefore) || r.minutesBefore.length > 12) throw new Error('délais invalides');
  return {
    id: str(r.id, 'identifiant', 64), marketId: str(r.marketId, 'marché', 20), event: r.event,
    minutesBefore: r.minutesBefore.map((m) => { if (typeof m !== 'number') throw new Error('délai invalide'); return m; }),
    sound: isSound(r.sound) ? r.sound : 'carillon', enabled: r.enabled === true,
  };
}
