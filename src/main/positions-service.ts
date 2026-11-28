/**
 * Positions suivies : surveillance des prix pour les positions « ouvertes » saisies à la main.
 * Aucun ordre n'est envoyé : les SL / TP sont THÉORIQUES (franchissement du prix affiché par la source).
 * Notifications : approche du SL ou du TP (seuil en % de la distance initiale), puis franchissement.
 */
import type { Quote } from '../core/feed';
import type { Trade } from '../core/journal';
import type { Notifier, QuoteSource } from './alerts-service';
import type { Store, TrackedPosition } from './db/database';

export class PositionsService {
  private positions: TrackedPosition[] = [];
  private unsub: (() => void) | null = null;
  private listeners = new Set<() => void>();

  constructor(private store: Store, private feed: QuoteSource, private notifier: Notifier, private now: () => number = Date.now) {}

  start() {
    this.positions = this.store.listPositions();
    this.unsub = this.feed.subscribe([], (q) => this.onQuote(q));
    this.refreshWanted();
  }
  stop() { this.unsub?.(); }
  onChange(l: () => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit() { this.listeners.forEach((l) => l()); }
  private refreshWanted() {
    this.feed.setWanted('positions', [...new Set(this.positions.filter((p) => p.status !== 'clôturée').map((p) => p.symbol))]);
  }

  list() { return this.positions; }

  save(p: TrackedPosition): TrackedPosition {
    const dir = p.side === 'BUY' ? 1 : -1;
    if (!(p.entry > 0 && p.stopLoss > 0 && p.volume > 0)) throw new Error('Entrée, Stop Loss et volume doivent être positifs.');
    if ((p.entry - p.stopLoss) * dir <= 0) throw new Error(p.side === 'BUY' ? 'Pour un BUY, le Stop Loss doit être sous l’entrée.' : 'Pour un SELL, le Stop Loss doit être au-dessus de l’entrée.');
    if (p.takeProfit !== null && (p.takeProfit - p.entry) * dir <= 0) throw new Error(p.side === 'BUY' ? 'Pour un BUY, le Take Profit doit être au-dessus de l’entrée.' : 'Pour un SELL, le Take Profit doit être sous l’entrée.');
    if (!(p.proximityPct >= 0 && p.proximityPct < 100)) throw new Error('Seuil d’approche invalide (0 à 99 %).');
    const ex = this.positions.find((x) => x.id === p.id);
    // niveaux modifiés : les notifications sont réarmées
    const next: TrackedPosition = { ...p, createdAt: ex?.createdAt ?? this.now(),
      alerted: ex && ex.stopLoss === p.stopLoss && ex.takeProfit === p.takeProfit ? ex.alerted : { sl: false, tp: false, slHit: false, tpHit: false },
      openedAt: p.status === 'ouverte' ? (ex?.openedAt ?? p.openedAt ?? this.now()) : p.openedAt };
    this.store.savePosition(next);
    this.positions = ex ? this.positions.map((x) => (x.id === p.id ? next : x)) : [next, ...this.positions];
    this.refreshWanted();
    this.emit();
    return next;
  }

  remove(id: string) {
    this.store.deletePosition(id);
    this.positions = this.positions.filter((p) => p.id !== id);
    this.refreshWanted();
    this.emit();
  }

  /** Clôture : la position devient un trade du journal (résultat calculé par l'appelant avec le moteur de calcul). */
  close(id: string, exit: number, result: number, currency: string, strategy: string, comment: string): Trade {
    const p = this.positions.find((x) => x.id === id);
    if (!p) throw new Error('position introuvable');
    if (!(exit > 0) || !Number.isFinite(result)) throw new Error('Prix de sortie et résultat requis.');
    const t: Trade = {
      id: `tr-${p.id}`, symbol: p.instrument, side: p.side, entry: p.entry, stopLoss: p.stopLoss, takeProfit: p.takeProfit, exit,
      volume: p.volume, openedAt: p.openedAt ?? p.createdAt, closedAt: this.now(), result, currency, strategy, comment: comment || p.note, screenshots: [],
    };
    this.store.saveTrade(t);
    const closed: TrackedPosition = { ...p, status: 'clôturée' };
    this.store.savePosition(closed);
    this.positions = this.positions.map((x) => (x.id === id ? closed : x));
    this.refreshWanted();
    this.emit();
    return t;
  }

  onQuote(q: Quote) {
    for (const p of this.positions) {
      if (p.status !== 'ouverte' || p.symbol !== q.symbol) continue;
      const price = q.last;
      const dir = p.side === 'BUY' ? 1 : -1;
      const a = { ...p.alerted };
      const msgs: { text: string; sound: string }[] = [];
      const slDist = Math.abs(p.entry - p.stopLoss);
      const toSl = (price - p.stopLoss) * dir; // > 0 : SL pas encore touché
      if (toSl <= 0 && !a.slHit) { a.slHit = true; msgs.push({ text: `Stop Loss théorique atteint (${p.stopLoss}) — prix ${price}`, sound: 'alarme' }); }
      else if (toSl > 0 && toSl <= (slDist * p.proximityPct) / 100 && !a.sl) { a.sl = true; msgs.push({ text: `Le prix approche du Stop Loss ${p.stopLoss} (prix ${price})`, sound: 'bip' }); }
      else if (toSl > (slDist * p.proximityPct * 2) / 100) a.sl = false;
      if (p.takeProfit !== null) {
        const tpDist = Math.abs(p.takeProfit - p.entry);
        const toTp = (p.takeProfit - price) * dir;
        if (toTp <= 0 && !a.tpHit) { a.tpHit = true; msgs.push({ text: `Take Profit théorique atteint (${p.takeProfit}) — prix ${price}`, sound: 'carillon' }); }
        else if (toTp > 0 && toTp <= (tpDist * p.proximityPct) / 100 && !a.tp) { a.tp = true; msgs.push({ text: `Le prix approche du Take Profit ${p.takeProfit} (prix ${price})`, sound: 'doux' }); }
        else if (toTp > (tpDist * p.proximityPct * 2) / 100) a.tp = false;
      }
      if (JSON.stringify(a) === JSON.stringify(p.alerted)) continue;
      const next = { ...p, alerted: a };
      this.store.savePosition(next);
      this.positions = this.positions.map((x) => (x.id === p.id ? next : x));
      for (const m of msgs) {
        this.store.addEvent({ alertId: null, symbol: p.symbol, kind: 'position' as never, target: 0, observed: price, time: q.time, source: q.source, nature: q.nature,
          message: `${p.side} ${p.instrument} : ${m.text}` });
        this.notifier.notify({ title: `Position ${p.side} ${p.instrument}`, body: `${m.text}\n${q.source} (${q.nature}) — aucun ordre n’est passé automatiquement.`, sound: m.sound, windows: true, app: true, symbol: p.symbol });
      }
      this.emit();
    }
  }
}
