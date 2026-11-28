/**
 * Horaires des marchés : calcul fondé sur les fuseaux IANA (Intl), donc heure d'été/hiver automatique.
 * Les horaires sont des DONNÉES configurables (fichier de marchés), pas du code figé.
 * Jours fériés : liste de dates locales par marché (calendrier à charger / saisir) ; si elle est vide,
 * le statut le signale (`holidaysLoaded: false`).
 */

export interface MarketDef {
  id: string;
  name: string;
  country: string;
  flag: string; // code pays ISO 3166-1 alpha-2 (drapeau rendu par l'interface)
  region: 'Europe' | 'Amérique du Nord' | 'Asie' | 'Océanie' | 'Forex';
  timeZone: string; // IANA
  open: string; // « HH:MM » heure locale de la place
  close: string;
  /** Pause de mi-journée éventuelle (heure locale). */
  breaks?: { start: string; end: string }[];
  /** Jours de séance, 1 = lundi … 7 = dimanche. */
  days: number[];
  /** Dates locales fermées (« AAAA-MM-JJ »). */
  holidays?: string[];
  source: string;
}

export type MarketStatus = 'OUVERT' | 'FERMÉ' | 'PRÉ-OUVERTURE' | 'PRÉ-FERMETURE' | 'PAUSE';

export interface MarketState {
  status: MarketStatus;
  localTime: string; // « HH:MM:SS »
  localDate: string; // « AAAA-MM-JJ »
  nextOpen: Date | null;
  nextClose: Date | null;
  msToOpen: number | null;
  msToClose: number | null;
  holidaysLoaded: boolean;
}

// ---------- fuseaux horaires ----------
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}
const WD: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export interface LocalParts { y: number; m: number; d: number; h: number; mi: number; s: number; wd: number }

export function localParts(date: Date, tz: string): LocalParts {
  const p = Object.fromEntries(fmt(tz).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: WD[p.weekday] };
}

/** Décalage (ms) du fuseau à l'instant donné : heure locale − UTC. */
export function tzOffsetMs(date: Date, tz: string): number {
  const p = localParts(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant UTC correspondant à une heure murale locale (deux passes pour gérer le changement d'heure). */
export function zonedTimeToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  t = guess - tzOffsetMs(new Date(t), tz);
  return new Date(t);
}

const hm = (s: string) => { const [h, m] = s.split(':').map(Number); return { h, m }; };
const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (p: { y: number; m: number; d: number }) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

/** Intervalles de séance [début, fin] en UTC pour la date locale (y, m, d), pauses exclues. */
function sessionIntervals(mk: MarketDef, y: number, m: number, d: number): [number, number][] {
  const at = (s: string) => { const { h, m: mi } = hm(s); return zonedTimeToUtc(y, m, d, h, mi, mk.timeZone).getTime(); };
  const open = at(mk.open);
  let close = at(mk.close);
  if (close <= open) close += 24 * 3600e3; // séance qui passe minuit (rare)
  const cuts = (mk.breaks ?? []).map((b) => [at(b.start), at(b.end)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cur = open;
  for (const [bs, be] of cuts) { out.push([cur, bs]); cur = be; }
  out.push([cur, close]);
  return out;
}

function tradingDay(mk: MarketDef, p: { y: number; m: number; d: number; wd: number }) {
  return mk.days.includes(p.wd) && !(mk.holidays ?? []).includes(isoDate(p));
}

/** État du marché à l'instant `now`. `preMinutes` : fenêtre de PRÉ-OUVERTURE / PRÉ-FERMETURE. */
export function marketState(mk: MarketDef, now: Date, preMinutes = 30): MarketState {
  const t = now.getTime();
  const lp = localParts(now, mk.timeZone);
  // on balaie de la veille à J+14 (jours locaux) pour trouver la séance en cours et les suivantes
  const intervals: [number, number, boolean][] = []; // [début, fin, finDeSéance]
  for (let k = -1; k <= 14; k++) {
    const base = new Date(Date.UTC(lp.y, lp.m - 1, lp.d + k));
    const p = { y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: base.getUTCDate(), wd: ((base.getUTCDay() + 6) % 7) + 1 };
    if (!tradingDay(mk, p)) continue;
    const iv = sessionIntervals(mk, p.y, p.m, p.d);
    iv.forEach(([a, b], i) => intervals.push([a, b, i === iv.length - 1]));
  }
  const cur = intervals.find(([a, b]) => t >= a && t < b);
  const nextOpenIv = intervals.find(([a]) => a > t);
  const nextOpen = nextOpenIv ? new Date(nextOpenIv[0]) : null;
  let nextClose: Date | null = null;
  if (cur) nextClose = new Date(cur[1]);
  else { const n = intervals.find(([, b]) => b > t); nextClose = n ? new Date(n[1]) : null; }

  let status: MarketStatus;
  const pre = preMinutes * 60e3;
  if (cur) {
    status = cur[1] - t <= pre ? 'PRÉ-FERMETURE' : 'OUVERT';
  } else {
    // entre deux parties de la même journée = PAUSE
    const prev = [...intervals].reverse().find(([, b]) => b <= t);
    const inBreak = prev && !prev[2] && nextOpenIv && nextOpenIv[0] - prev[1] < 6 * 3600e3;
    if (inBreak) status = 'PAUSE';
    else status = nextOpen && nextOpen.getTime() - t <= pre ? 'PRÉ-OUVERTURE' : 'FERMÉ';
  }
  return {
    status,
    localTime: `${pad(lp.h)}:${pad(lp.mi)}:${pad(lp.s)}`,
    localDate: isoDate(lp),
    nextOpen,
    nextClose,
    msToOpen: nextOpen ? nextOpen.getTime() - t : null,
    msToClose: nextClose ? nextClose.getTime() - t : null,
    holidaysLoaded: (mk.holidays ?? []).length > 0,
  };
}

const WEEK = [1, 2, 3, 4, 5];
const SRC = 'Site officiel de chaque place (séance continue), relevé le 28/11/2026 — modifiable dans les paramètres';

/** Horaires par défaut (séance continue, heure locale). */
export const DEFAULT_MARKETS: MarketDef[] = [
  { id: 'LSE', name: 'London Stock Exchange', country: 'Royaume-Uni', flag: 'GB', region: 'Europe', timeZone: 'Europe/London', open: '08:00', close: '16:30', days: WEEK, source: SRC },
  { id: 'EPA', name: 'Euronext Paris', country: 'France', flag: 'FR', region: 'Europe', timeZone: 'Europe/Paris', open: '09:00', close: '17:30', days: WEEK, source: SRC },
  { id: 'XETRA', name: 'Deutsche Börse / Xetra', country: 'Allemagne', flag: 'DE', region: 'Europe', timeZone: 'Europe/Berlin', open: '09:00', close: '17:30', days: WEEK, source: SRC },
  { id: 'NYSE', name: 'New York Stock Exchange', country: 'États-Unis', flag: 'US', region: 'Amérique du Nord', timeZone: 'America/New_York', open: '09:30', close: '16:00', days: WEEK, source: SRC },
  { id: 'NASDAQ', name: 'NASDAQ', country: 'États-Unis', flag: 'US', region: 'Amérique du Nord', timeZone: 'America/New_York', open: '09:30', close: '16:00', days: WEEK, source: SRC },
  { id: 'TSX', name: 'Toronto Stock Exchange', country: 'Canada', flag: 'CA', region: 'Amérique du Nord', timeZone: 'America/Toronto', open: '09:30', close: '16:00', days: WEEK, source: SRC },
  { id: 'TSE', name: 'Tokyo Stock Exchange', country: 'Japon', flag: 'JP', region: 'Asie', timeZone: 'Asia/Tokyo', open: '09:00', close: '15:30', breaks: [{ start: '11:30', end: '12:30' }], days: WEEK, source: SRC },
  { id: 'SSE', name: 'Shanghai Stock Exchange', country: 'Chine', flag: 'CN', region: 'Asie', timeZone: 'Asia/Shanghai', open: '09:30', close: '15:00', breaks: [{ start: '11:30', end: '13:00' }], days: WEEK, source: SRC },
  { id: 'HKEX', name: 'Hong Kong Stock Exchange', country: 'Hong Kong', flag: 'HK', region: 'Asie', timeZone: 'Asia/Hong_Kong', open: '09:30', close: '16:00', breaks: [{ start: '12:00', end: '13:00' }], days: WEEK, source: SRC },
  { id: 'SGX', name: 'Singapore Exchange', country: 'Singapour', flag: 'SG', region: 'Asie', timeZone: 'Asia/Singapore', open: '09:00', close: '17:00', breaks: [{ start: '12:00', end: '13:00' }], days: WEEK, source: SRC },
  { id: 'ASX', name: 'Australian Securities Exchange', country: 'Australie', flag: 'AU', region: 'Océanie', timeZone: 'Australia/Sydney', open: '10:00', close: '16:00', days: WEEK, source: SRC },
  // Sessions Forex : conventions de place (pas d'horaire officiel unique)
  { id: 'FX-SYD', name: 'Session de Sydney', country: 'Australie', flag: 'AU', region: 'Forex', timeZone: 'Australia/Sydney', open: '07:00', close: '16:00', days: WEEK, source: 'Convention de marché Forex' },
  { id: 'FX-TYO', name: 'Session de Tokyo', country: 'Japon', flag: 'JP', region: 'Forex', timeZone: 'Asia/Tokyo', open: '09:00', close: '18:00', days: WEEK, source: 'Convention de marché Forex' },
  { id: 'FX-LON', name: 'Session de Londres', country: 'Royaume-Uni', flag: 'GB', region: 'Forex', timeZone: 'Europe/London', open: '08:00', close: '17:00', days: WEEK, source: 'Convention de marché Forex' },
  { id: 'FX-NY', name: 'Session de New York', country: 'États-Unis', flag: 'US', region: 'Forex', timeZone: 'America/New_York', open: '08:00', close: '17:00', days: WEEK, source: 'Convention de marché Forex' },
];

/** Séances (pauses exclues) qui recoupent [from, to] (ms UTC), jours non ouvrés et fériés exclus. */
export function sessionsBetween(mk: MarketDef, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const start = localParts(new Date(from), mk.timeZone);
  const days = Math.ceil((to - from) / 86400e3) + 2;
  for (let k = -1; k <= days; k++) {
    const base = new Date(Date.UTC(start.y, start.m - 1, start.d + k));
    const p = { y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: base.getUTCDate(), wd: ((base.getUTCDay() + 6) % 7) + 1 };
    if (!tradingDay(mk, p)) continue;
    for (const [a, b] of sessionIntervals(mk, p.y, p.m, p.d)) if (b > from && a < to) out.push([Math.max(a, from), Math.min(b, to)]);
  }
  return out;
}
