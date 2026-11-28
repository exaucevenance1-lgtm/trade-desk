/**
 * Calendrier économique : lecture de l'export public hebdomadaire (format ForexFactory, nfs.faireconomy.media),
 * classement des événements, filtres et rappels avant publication. Fonctions pures.
 * La source gratuite ne fournit que la semaine en cours et PAS la valeur publiée : `actual` reste null
 * (jamais inventée) tant qu'aucune source ne la donne.
 */

export type Impact = 'élevé' | 'moyen' | 'faible' | 'férié';
export type Category =
  | 'Banque centrale' | 'Taux d’intérêt' | 'Inflation' | 'Emploi / NFP' | 'Chômage' | 'PIB' | 'PMI' | 'Ventes au détail' | 'Discours' | 'Autre';

export interface EconEvent {
  id: string;
  time: number; // ms UTC
  currency: string;
  flag: string; // code pays pour le drapeau
  title: string;
  impact: Impact;
  category: Category;
  forecast: string | null;
  previous: string | null;
  actual: string | null;
  source: string;
}

export const CURRENCY_FLAG: Record<string, string> = {
  USD: 'US', EUR: 'EU', GBP: 'GB', JPY: 'JP', AUD: 'AU', NZD: 'NZ', CAD: 'CA', CHF: 'CH', CNY: 'CN', ALL: 'UN',
};
const IMPACT: Record<string, Impact> = { High: 'élevé', Medium: 'moyen', Low: 'faible', Holiday: 'férié' };

/** Classement par mots-clés du titre anglais de la source. */
export function categorize(title: string): Category {
  const t = title.toLowerCase();
  if (/speaks|testifies|press conference|speech|minutes/.test(t)) return /minutes|press conference/.test(t) ? 'Banque centrale' : 'Discours';
  if (/rate decision|cash rate|interest rate|funds rate|refinancing|policy rate|bank rate/.test(t)) return 'Taux d’intérêt';
  if (/fomc|ecb|boe|boj|rba|rbnz|boc|snb|monetary policy|statement/.test(t)) return 'Banque centrale';
  if (/cpi|ppi|pce|inflation|price index|hicp/.test(t)) return 'Inflation';
  if (/non-farm|nonfarm|employment change|payroll|adp|jobless claims|jolts/.test(t)) return 'Emploi / NFP';
  if (/unemployment|claimant/.test(t)) return 'Chômage';
  if (/gdp/.test(t)) return 'PIB';
  if (/pmi|ism/.test(t)) return 'PMI';
  if (/retail sales/.test(t)) return 'Ventes au détail';
  return 'Autre';
}

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

export class CalendarError extends Error {}

/** Lit la réponse brute (texte) ; lève une erreur explicite pour une limite de requêtes ou un format inattendu. */
export function parseCalendar(text: string, source = 'ForexFactory (export hebdomadaire nfs.faireconomy.media)'): EconEvent[] {
  if (/rate limited/i.test(text.slice(0, 2000))) throw new CalendarError('Limite de requêtes de la source atteinte : nouvel essai plus tard (données en cache conservées).');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new CalendarError('Réponse du calendrier illisible (format inattendu).'); }
  if (!Array.isArray(raw)) throw new CalendarError('Réponse du calendrier illisible (liste attendue).');
  const out: EconEvent[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const time = Date.parse(String(r.date ?? ''));
    if (!Number.isFinite(time) || typeof r.title !== 'string' || typeof r.country !== 'string') continue;
    const cur = r.country.toUpperCase();
    const s = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
    out.push({
      id: hash(`${time}|${cur}|${r.title}`), time, currency: cur, flag: CURRENCY_FLAG[cur] ?? 'UN', title: r.title,
      impact: IMPACT[String(r.impact)] ?? 'faible', category: categorize(r.title),
      forecast: s(r.forecast), previous: s(r.previous), actual: s(r.actual), source,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

export interface CalendarFilter { currencies: string[]; impacts: Impact[]; categories: Category[]; search: string }

export function filterEvents(ev: EconEvent[], f: Partial<CalendarFilter>): EconEvent[] {
  const q = (f.search ?? '').trim().toLowerCase();
  return ev.filter((e) =>
    (!f.currencies?.length || f.currencies.includes(e.currency))
    && (!f.impacts?.length || f.impacts.includes(e.impact))
    && (!f.categories?.length || f.categories.includes(e.category))
    && (!q || e.title.toLowerCase().includes(q) || e.currency.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)));
}

/** Règle d'alerte d'événements : devises et importances suivies, délais avant publication. */
export interface EventRule {
  id: string;
  currencies: string[]; // vide = toutes
  impacts: Impact[];
  minutesBefore: number[];
  sound: string;
  enabled: boolean;
}

export interface EventReminder { key: string; event: EconEvent; minutesBefore: number; sound: string }

/** Rappels dont l'heure (publication − minutes) est dans ]from, to], avec la même tolérance que les sessions. */
export function dueEventReminders(events: EconEvent[], rules: EventRule[], from: number, to: number, graceMs = 120000): EventReminder[] {
  const start = Math.max(from, to - graceMs);
  const out: EventReminder[] = [];
  const seen = new Set<string>();
  for (const r of rules) {
    if (!r.enabled) continue;
    for (const e of filterEvents(events, { currencies: r.currencies, impacts: r.impacts })) {
      for (const m of r.minutesBefore) {
        const at = e.time - m * 60e3;
        const key = `cal|${e.id}|${m}`;
        if (at > start && at <= to && !seen.has(key)) { seen.add(key); out.push({ key, event: e, minutesBefore: m, sound: r.sound }); }
      }
    }
  }
  return out;
}
