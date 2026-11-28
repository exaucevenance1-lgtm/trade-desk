/**
 * Moteur d'alertes de prix — fonctions pures et déterministes.
 *
 * Règle du franchissement : une alerte de niveau se déclenche quand le prix PASSE le niveau entre deux cotations
 * successives de la même source (ou le touche exactement). La première cotation reçue sert de référence :
 * une alerte créée alors que le prix est déjà au-delà ne se déclenche pas à tort.
 */
import type { Quote } from './feed';

export type AlertKind = 'touch' | 'above' | 'below' | 'zone' | 'change' | 'volatility';
export type RepeatMode = 'once' | 'repeat';
export type NotifyMode = 'windows' | 'sound' | 'app';

export interface PriceAlert {
  id: string;
  symbol: string;
  kind: AlertKind;
  /** Niveau (touch / above / below). */
  level?: number;
  /** Zone (zone). */
  low?: number;
  high?: number;
  /** Variation depuis la clôture précédente, en % (change) : |var| ≥ pct, ou signée si `direction`. */
  pct?: number;
  direction?: 'up' | 'down' | 'both';
  /** Volatilité : amplitude (haut − bas) / prix ≥ pct sur la fenêtre `windowMin`. */
  windowMin?: number;
  sound: string;
  notify: NotifyMode[];
  expiresAt: number | null;
  repeat: RepeatMode;
  /** Délai minimal entre deux déclenchements en mode répétition (minutes). */
  cooldownMin: number;
  active: boolean;
  note?: string;
  createdAt: number;
  lastTriggeredAt: number | null;
  triggerCount: number;
}

/** État d'évaluation par alerte (non persistant). */
export interface EvalState {
  prev: number | null;
  source: string | null;
  inZone: boolean | null;
  window: { t: number; p: number }[];
  changeArmed: boolean;
}
export const newState = (): EvalState => ({ prev: null, source: null, inZone: null, window: [], changeArmed: true });

export interface Trigger {
  alertId: string;
  symbol: string;
  kind: AlertKind;
  /** Valeur de déclenchement (niveau, borne de zone, % visé). */
  target: number;
  observed: number;
  time: number;
  source: string;
  nature: string;
  message: string;
}

export function validateAlert(a: Partial<PriceAlert>): string[] {
  const e: string[] = [];
  const pos = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0;
  if (!a.symbol) e.push('Choisissez un actif.');
  switch (a.kind) {
    case 'touch': case 'above': case 'below':
      if (!pos(a.level)) e.push('Le prix déclencheur doit être un nombre positif.');
      break;
    case 'zone':
      if (!pos(a.low) || !pos(a.high)) e.push('Les deux bornes de la zone doivent être positives.');
      else if (a.low! >= a.high!) e.push('La borne basse doit être inférieure à la borne haute.');
      break;
    case 'change':
      if (!pos(a.pct)) e.push('La variation doit être un pourcentage positif.');
      break;
    case 'volatility':
      if (!pos(a.pct)) e.push("L'amplitude doit être un pourcentage positif.");
      if (!pos(a.windowMin)) e.push('La durée de la fenêtre doit être positive.');
      break;
    default: e.push("Type d'alerte inconnu.");
  }
  if (a.expiresAt != null && a.expiresAt <= Date.now()) e.push("La date d'expiration est déjà passée.");
  if (a.repeat === 'repeat' && !(typeof a.cooldownMin === 'number' && a.cooldownMin >= 0)) e.push('Délai entre répétitions invalide.');
  return e;
}

/** Libellé lisible de la condition. */
export function describeAlert(a: PriceAlert, fmt: (n: number) => string = String): string {
  switch (a.kind) {
    case 'touch': return `${a.symbol} atteint ${fmt(a.level!)}`;
    case 'above': return `${a.symbol} passe au-dessus de ${fmt(a.level!)}`;
    case 'below': return `${a.symbol} passe sous ${fmt(a.level!)}`;
    case 'zone': return `${a.symbol} revient dans la zone ${fmt(a.low!)} – ${fmt(a.high!)}`;
    case 'change': return `${a.symbol} varie de ${a.direction === 'up' ? '+' : a.direction === 'down' ? '−' : '±'}${a.pct} % sur la journée`;
    case 'volatility': return `${a.symbol} : amplitude ≥ ${a.pct} % en ${a.windowMin} min`;
  }
}

/**
 * Évalue une alerte pour une nouvelle cotation. Modifie `st` et renvoie le déclenchement éventuel.
 * Ne gère pas l'expiration ni la répétition (voir `canFire`).
 */
export function evaluate(a: PriceAlert, st: EvalState, q: Quote): Trigger | null {
  const p = q.last;
  if (q.symbol !== a.symbol || !Number.isFinite(p)) return null;
  // changement de source : on repart de zéro (jamais de comparaison entre deux sources différentes)
  if (st.source !== q.source) { Object.assign(st, newState(), { source: q.source }); }
  const prev = st.prev;
  st.prev = p;
  const hit = (target: number, message: string): Trigger => ({
    alertId: a.id, symbol: a.symbol, kind: a.kind, target, observed: p, time: q.time, source: q.source, nature: q.nature, message,
  });

  switch (a.kind) {
    case 'touch': {
      const L = a.level!;
      if (prev === null) return p === L ? hit(L, `${a.symbol} touche ${L}`) : null;
      return (prev < L && p >= L) || (prev > L && p <= L) ? hit(L, `${a.symbol} a atteint ${L}`) : null;
    }
    case 'above': {
      const L = a.level!;
      return prev !== null && prev <= L && p > L ? hit(L, `${a.symbol} est passé au-dessus de ${L}`) : null;
    }
    case 'below': {
      const L = a.level!;
      return prev !== null && prev >= L && p < L ? hit(L, `${a.symbol} est passé sous ${L}`) : null;
    }
    case 'zone': {
      const inside = p >= a.low! && p <= a.high!;
      const was = st.inZone;
      st.inZone = inside;
      if (was === false && inside) return hit(p > (a.low! + a.high!) / 2 ? a.high! : a.low!, `${a.symbol} est revenu dans la zone ${a.low} – ${a.high}`);
      return null;
    }
    case 'change': {
      const c = q.changePct;
      const dir = a.direction ?? 'both';
      const ok = dir === 'up' ? c >= a.pct! : dir === 'down' ? c <= -a.pct! : Math.abs(c) >= a.pct!;
      // réarmement quand la variation repasse sous le seuil (évite une alerte à chaque cotation)
      if (!ok) { st.changeArmed = true; return null; }
      if (!st.changeArmed) return null;
      st.changeArmed = false;
      return hit(a.pct!, `${a.symbol} varie de ${c >= 0 ? '+' : ''}${c.toFixed(2)} % sur la journée`);
    }
    case 'volatility': {
      const span = a.windowMin! * 60e3;
      st.window.push({ t: q.time, p });
      while (st.window.length && st.window[0].t < q.time - span) st.window.shift();
      if (st.window.length < 2 || q.time - st.window[0].t < span * 0.5) return null; // fenêtre trop courte : pas de conclusion
      const hi = Math.max(...st.window.map((x) => x.p)), lo = Math.min(...st.window.map((x) => x.p));
      const amp = ((hi - lo) / p) * 100;
      if (amp < a.pct!) { st.changeArmed = true; return null; }
      if (!st.changeArmed) return null;
      st.changeArmed = false;
      return hit(a.pct!, `${a.symbol} : amplitude de ${amp.toFixed(2)} % en ${a.windowMin} min`);
    }
  }
}

/** L'alerte peut-elle se déclencher maintenant (active, non expirée, délai de répétition respecté) ? */
export function canFire(a: PriceAlert, now: number): boolean {
  if (!a.active) return false;
  if (a.expiresAt !== null && now >= a.expiresAt) return false;
  if (a.repeat === 'once') return a.triggerCount === 0;
  return a.lastTriggeredAt === null || now - a.lastTriggeredAt >= a.cooldownMin * 60e3;
}

/** Mise à jour de l'alerte après un déclenchement. */
export function afterFire(a: PriceAlert, now: number): PriceAlert {
  return { ...a, lastTriggeredAt: now, triggerCount: a.triggerCount + 1, active: a.repeat === 'repeat' };
}

/** Distance (en %) entre le prix et le déclenchement, pour la liste et « proche des niveaux surveillés ». */
export function distancePct(a: PriceAlert, price: number): number | null {
  if (a.kind === 'touch' || a.kind === 'above' || a.kind === 'below') return ((a.level! - price) / price) * 100;
  if (a.kind === 'zone') {
    if (price >= a.low! && price <= a.high!) return 0;
    const edge = price < a.low! ? a.low! : a.high!;
    return ((edge - price) / price) * 100;
  }
  return null;
}
