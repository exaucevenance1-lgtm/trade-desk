/**
 * Connecteur MetaTrader 5 via le pont Python `bridge/mt5_bridge.py` (lecture seule).
 * Prix exacts du courtier (Exness) pour l'or, le BTC, etc. Le pont est relancé automatiquement s'il s'arrête,
 * et un battement (ping) toutes les 10 s détecte un pont bloqué.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { backoffDelay } from '../../core/backoff';
import { detectSuffix, resolveMt5 } from '../../core/catalog';
import type { Candle, Timeframe } from '../../core/feed';
import { Provider } from './provider';

interface InitInfo { server: string | null; currency: string | null; mode: string; connected: boolean; symbols: string[] }
interface Tick { symbol: string; bid: number; ask: number; timeMsc: number; day: { open: number; high: number; low: number; prevClose: number | null; tickVolume: number } | null }

export class Mt5Provider extends Provider {
  readonly id = 'mt5' as const;
  readonly label = 'MetaTrader 5 (courtier)';
  readonly nature = 'TEMPS RÉEL' as const;
  readonly expectedEveryMs = 2000;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private info: InitInfo | null = null;
  private suffix: string | undefined;
  private subs: string[] = [];
  private stopped = false;
  private attempt = 0;
  private retry: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private pythonIdx = 0;

  /** `python` : commandes essayées dans l'ordre (ex. [['python'], ['py', '-3']]). */
  constructor(private bridgePath: string, private pythons: string[][] = [['python'], ['py', '-3']]) { super(); }

  start() {
    this.stopped = false;
    this.launch();
  }

  stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.proc?.kill();
    this.proc = null;
    this.setState('déconnecté', 'arrêté');
  }

  private launch() {
    const [cmd, ...args] = this.pythons[this.pythonIdx % this.pythons.length];
    this.setState(this.reconnects ? 'reconnexion' : 'connexion', `démarrage du pont (${cmd})`);
    let p: ChildProcessWithoutNullStreams;
    try {
      p = spawn(cmd, [...args, '-I', this.bridgePath], { windowsHide: true, stdio: 'pipe' });
    } catch (e) {
      this.fail(`Python introuvable (${cmd}) : ${(e as Error).message}`, true);
      return;
    }
    this.proc = p;
    p.stdout.setEncoding('utf8');
    createInterface({ input: p.stdout }).on('line', (l) => this.onLine(l));
    let stderr = '';
    p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-500); });
    p.on('error', (e) => this.fail(`Python introuvable (${cmd}) : ${e.message}`, true));
    p.on('exit', (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.rejectAll('pont MT5 arrêté');
      if (!this.stopped) this.fail(code === 2 ? 'Paquet Python MetaTrader5 absent (pip install MetaTrader5)' : `pont arrêté (code ${code}) ${stderr.trim().split('\n').pop() ?? ''}`, false);
    });
    void this.request<InitInfo>('init', {}, 30000).then((info) => {
      this.info = info;
      this.suffix = detectSuffix(info.symbols);
      this.attempt = 0;
      this.setState(info.connected ? 'connecté' : 'reconnexion',
        info.connected ? `${info.server ?? 'serveur ?'} · compte ${info.mode}` : 'terminal MT5 ouvert mais non connecté au serveur');
      if (this.subs.length) void this.request('subscribe', { symbols: this.subs });
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        this.request('ping', {}, 8000).catch(() => { this.proc?.kill(); });
      }, 10000);
    }).catch((e: Error) => this.fail(e.message, false));
  }

  private fail(msg: string, pythonMissing: boolean) {
    if (this.stopped) return;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.proc?.kill();
    this.proc = null;
    if (pythonMissing) this.pythonIdx++;
    const delay = backoffDelay(this.attempt++, 2000, 60000);
    this.reconnects++;
    this.setState(pythonMissing && this.pythonIdx >= this.pythons.length ? 'indisponible' : 'reconnexion',
      `nouvelle tentative dans ${Math.round(delay / 1000)} s`, msg);
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.launch(), delay);
  }

  private onLine(line: string) {
    let m: Record<string, unknown>;
    try { m = JSON.parse(line); } catch { return; }
    this.touch();
    if (m.event === 'tick') return this.onTick(m as unknown as Tick);
    if (m.event === 'status') {
      const c = Boolean(m.connected);
      this.setState(c ? 'connecté' : 'reconnexion', c ? `${this.info?.server ?? ''} · compte ${this.info?.mode ?? ''}` : 'terminal MT5 déconnecté du serveur du courtier');
      return;
    }
    if (m.event === 'fatal') { this.fail(String(m.error), false); return; }
    const p = this.pending.get(m.id as number);
    if (!p) return;
    this.pending.delete(m.id as number);
    clearTimeout(p.timer);
    if (m.ok) p.resolve(m.data); else p.reject(new Error(String(m.error)));
  }

  private onTick(t: Tick) {
    const d = t.day;
    const ref = d?.prevClose ?? d?.open ?? null;
    this.emit({
      ticker: t.symbol, bid: t.bid, ask: t.ask, last: t.bid,
      open: d?.open ?? t.bid, high: Math.max(d?.high ?? t.bid, t.bid), low: Math.min(d?.low ?? t.bid, t.bid),
      prevClose: ref ?? t.bid, change: ref !== null ? t.bid - ref : 0, changePct: ref ? ((t.bid - ref) / ref) * 100 : 0,
      volume: d?.tickVolume ?? null, time: t.timeMsc, nature: 'TEMPS RÉEL',
    });
  }

  private request<T>(cmd: string, args: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
    if (!this.proc) return Promise.reject(new Error('pont MT5 non démarré'));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`délai dépassé (${cmd})`)); }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.proc!.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n');
    });
  }

  private rejectAll(reason: string) {
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error(reason)); }
    this.pending.clear();
  }

  /** Routable seulement quand le terminal est connecté : sinon les symboles basculent sur une autre source. */
  override get ready() { return this.state === 'connecté' && this.info !== null; }

  resolve(ticker: string) {
    return this.info ? resolveMt5(ticker, this.info.symbols, this.suffix) : null;
  }

  setSubscriptions(native: string[]) {
    this.subs = native;
    if (this.proc && this.info) void this.request('subscribe', { symbols: native }).catch(() => {});
  }

  async history(native: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    const rows = await this.request<number[][]>('history', { symbol: native, tf, count: limit }, 30000);
    return rows.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
  }

  sourceLabel(native: string) {
    return `MT5 ${this.info?.server ?? ''} · ${native}${this.info ? ` (compte ${this.info.mode})` : ''}`;
  }
}
