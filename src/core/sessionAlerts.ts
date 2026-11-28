/**
 * Alertes de sessions de marché : notifications X minutes avant l'ouverture ou la fermeture d'une place.
 * Calcul fondé sur `marketState` (fuseaux IANA, heure d'été). Fonction pure : à partir de l'instant
 * précédent et de l'instant présent, renvoie les rappels dont l'heure est passée entre les deux.
 */
import { sessionsBetween, type MarketDef } from './sessions';

export interface SessionRule {
  id: string;
  marketId: string;
  event: 'open' | 'close';
  minutesBefore: number[];
  sound: string;
  enabled: boolean;
}

export const DEFAULT_OPEN_MINUTES = [60, 30, 15, 5];
export const DEFAULT_CLOSE_MINUTES = [30, 15, 5];

export interface SessionReminder {
  key: string; // identifiant unique, pour ne jamais notifier deux fois
  ruleId: string;
  marketId: string;
  marketName: string;
  event: 'open' | 'close';
  minutesBefore: number;
  eventTime: number;
  sound: string;
}

/**
 * Rappels dont l'heure (événement − minutes) est dans ]from, to]. Un rappel manqué depuis plus de
 * `graceMs` (ordinateur en veille par ex.) n'est pas envoyé en retard.
 */
export function dueReminders(rules: SessionRule[], markets: MarketDef[], from: number, to: number, graceMs = 120000): SessionReminder[] {
  const out: SessionReminder[] = [];
  const start = Math.max(from, to - graceMs);
  for (const r of rules) {
    if (!r.enabled) continue;
    const m = markets.find((x) => x.id === r.marketId);
    if (!m) continue;
    const ev = nextEvent(m, r.event, start);
    if (ev === null) continue;
    for (const min of r.minutesBefore) {
      const at = ev - min * 60e3;
      if (at > start && at <= to) {
        out.push({ key: `${r.id}|${ev}|${min}`, ruleId: r.id, marketId: m.id, marketName: m.name,
          event: r.event, minutesBefore: min, eventTime: ev, sound: r.sound });
      }
    }
  }
  return out;
}

/**
 * Prochaine ouverture ou fermeture « de séance » après `t` : les reprises après la pause de midi
 * (Tokyo, Shanghai, Hong Kong, Singapour) ne comptent pas comme des ouvertures, ni la pause comme une fermeture.
 * Recherche sur 8 jours (couvre les week-ends et jours fériés configurés).
 */
export function nextEvent(m: MarketDef, event: 'open' | 'close', t: number): number | null {
  const iv = sessionsBetween(m, t - 86400e3, t + 8 * 86400e3);
  const GAP = 3 * 3600e3;
  for (let i = 0; i < iv.length; i++) {
    if (event === 'open') {
      const isStart = i === 0 || iv[i][0] - iv[i - 1][1] > GAP;
      if (isStart && iv[i][0] > t) return iv[i][0];
    } else {
      const isEnd = i === iv.length - 1 || iv[i + 1][0] - iv[i][1] > GAP;
      if (isEnd && iv[i][1] > t) return iv[i][1];
    }
  }
  return null;
}
