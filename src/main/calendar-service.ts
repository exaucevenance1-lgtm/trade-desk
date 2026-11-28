/**
 * Calendrier économique : téléchargement de l'export hebdomadaire gratuit, cache cumulatif en base
 * (les semaines passées restent consultables), rappels avant publication.
 * La source limite les requêtes : au plus une requête par heure, pause de 2 h après un refus,
 * jamais plus d'une requête toutes les 15 min même sur demande.
 */
import { CalendarError, dueEventReminders, parseCalendar, type EventRule } from '../core/calendar';
import type { Notifier } from './alerts-service';
import type { Store } from './db/database';

export const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const HOUR = 3600e3;

export interface CalendarStatus {
  lastFetch: number | null;
  lastAttempt: number | null;
  nextAllowed: number;
  error: string | null;
  source: string;
  coverage: string;
}

export function defaultEventRules(): EventRule[] {
  return [{ id: 'majeurs', currencies: ['USD', 'EUR', 'GBP', 'JPY'], impacts: ['élevé'], minutesBefore: [60, 30, 15, 5], sound: 'alarme', enabled: false }];
}

export class CalendarService {
  private rules: EventRule[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastCheck = 0;
  private meta: { lastFetch: number | null; lastAttempt: number | null; nextAllowed: number; error: string | null };
  private listeners = new Set<() => void>();

  constructor(private store: Store, private notifier: Notifier, private fetchFn: typeof fetch = (...a) => fetch(...a),
    private now: () => number = Date.now, private url = CALENDAR_URL) {
    this.meta = store.getSetting('calendar-meta', { lastFetch: null, lastAttempt: null, nextAllowed: 0, error: null });
  }

  /** `autoRefresh: false` : aucun téléchargement automatique (tests de démarrage, pour ménager la source). */
  start(opts: { autoRefresh?: boolean } = {}) {
    const auto = opts.autoRefresh ?? true;
    this.rules = this.store.listEventRules();
    if (!this.rules.length) { this.rules = defaultEventRules(); this.rules.forEach((r) => this.store.saveEventRule(r)); }
    this.lastCheck = this.now() - 15000;
    if (auto) void this.refreshIfDue();
    this.timer = setInterval(() => { this.tick(); if (auto) void this.refreshIfDue(); }, 15000);
  }
  stop() { if (this.timer) clearInterval(this.timer); }
  onChange(l: () => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit() { this.listeners.forEach((l) => l()); }

  status(): CalendarStatus {
    return { ...this.meta, source: 'ForexFactory — export hebdomadaire public (nfs.faireconomy.media)',
      coverage: 'Semaine en cours uniquement (les semaines déjà téléchargées restent en mémoire). Valeur publiée non fournie par cette source gratuite.' };
  }

  private saveMeta() { this.store.setSetting('calendar-meta', this.meta); }

  async refreshIfDue() {
    const now = this.now();
    if (this.meta.lastFetch === null || now - this.meta.lastFetch >= HOUR) await this.refresh();
  }

  /** Télécharge si la source le permet ; renvoie un message d'erreur lisible ou null. */
  async refresh(manual = false): Promise<string | null> {
    const now = this.now();
    if (now < this.meta.nextAllowed || (this.meta.lastAttempt !== null && now - this.meta.lastAttempt < 15 * 60e3)) {
      if (manual) {
        const wait = Math.max(this.meta.nextAllowed, (this.meta.lastAttempt ?? 0) + 15 * 60e3) - now;
        return `Pour respecter la limite de la source, prochaine mise à jour possible dans ${Math.ceil(wait / 60e3)} min.`;
      }
      return null;
    }
    this.meta.lastAttempt = now;
    try {
      const r = await this.fetchFn(this.url, { headers: { 'User-Agent': 'Mozilla/5.0 TradeDesk' } });
      const text = await r.text();
      if (r.status === 429) throw new CalendarError('Limite de requêtes de la source atteinte : nouvel essai plus tard (données en cache conservées).');
      if (!r.ok) throw new CalendarError(`Source indisponible (HTTP ${r.status}).`);
      const ev = parseCalendar(text);
      this.store.upsertEvents(ev, now);
      this.meta = { ...this.meta, lastFetch: now, error: null, nextAllowed: 0 };
    } catch (e) {
      const msg = e instanceof CalendarError ? e.message : `Connexion impossible au calendrier : ${(e as Error).message}`;
      this.meta.error = msg;
      this.meta.nextAllowed = now + (/Limite/.test(msg) ? 2 * HOUR : 15 * 60e3);
    }
    this.saveMeta();
    this.emit();
    return this.meta.error;
  }

  events(from: number, to: number) { return this.store.listEventsBetween(from, to); }

  rulesList() { return this.rules; }
  saveRule(r: EventRule) {
    if (!r.minutesBefore.length || !r.minutesBefore.every((m) => Number.isInteger(m) && m > 0 && m <= 1440)) throw new Error('délais : minutes entières entre 1 et 1440');
    const clean = { ...r, minutesBefore: [...new Set(r.minutesBefore)].sort((a, b) => b - a) };
    this.store.saveEventRule(clean);
    this.rules = this.rules.some((x) => x.id === r.id) ? this.rules.map((x) => (x.id === r.id ? clean : x)) : [...this.rules, clean];
    this.emit();
    return clean;
  }
  deleteRule(id: string) { this.store.deleteEventRule(id); this.rules = this.rules.filter((r) => r.id !== id); this.emit(); }

  tick() {
    const now = this.now();
    const events = this.store.listEventsBetween(now - HOUR, now + 25 * HOUR);
    for (const d of dueEventReminders(events, this.rules, this.lastCheck, now)) {
      if (!this.store.markSent(d.key)) continue;
      const e = d.event;
      const msg = `${e.currency} · ${e.title} dans ${d.minutesBefore} min (impact ${e.impact})${e.forecast ? ` — prévision ${e.forecast}` : ''}${e.previous ? `, précédent ${e.previous}` : ''}`;
      this.store.addEvent({ alertId: null, symbol: e.currency, kind: 'calendar' as never, target: d.minutesBefore, observed: 0, time: now,
        source: 'Calendrier économique', nature: '', message: msg });
      this.notifier.notify({ title: 'Événement économique', body: msg, sound: d.sound === 'aucun' ? null : d.sound, windows: true, app: true });
    }
    this.lastCheck = now;
  }
}
