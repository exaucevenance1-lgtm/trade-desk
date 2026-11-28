/**
 * Connecteurs de prix : lecture de réponses RÉELLES enregistrées le 28/11/2026, routage, reconnexion,
 * coupure réseau simulée (serveur WebSocket local), sécurité du pont MT5.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { backoffDelay, feedQuality } from '../src/core/backoff';
import { detectSuffix, resolveMt5 } from '../src/core/catalog';
import { aggregate, parseBinanceKlines, parseBinanceTicker, parseYahooChart } from '../src/core/parsers';
import { BinanceProvider } from '../src/main/feeds/binance';
import { FeedManager } from '../src/main/feeds/manager';
import { Provider } from '../src/main/feeds/provider';
import { YahooProvider } from '../src/main/feeds/yahoo';
import { logicalToTime, timeToLogical } from '../src/renderer/src/pages/charts/DrawingLayer';

const fx = (f: string) => JSON.parse(readFileSync(`tests/fixtures/${f}`, 'utf8'));

describe('lecture des réponses réelles', () => {
  it('Binance @ticker (enregistré)', () => {
    const raw = fx('binance-ticker.json');
    const q = parseBinanceTicker(raw)!;
    expect(q.ticker).toBe('BTCUSDT');
    expect(q.last).toBe(Number(raw.data.c));
    expect(q.changePct).toBe(Number(raw.data.P));
    expect(q.time).toBe(raw.data.E);
    expect(q.nature).toBe('TEMPS RÉEL');
    expect(q.ask).toBeGreaterThanOrEqual(q.bid);
  });
  it('message Binance incomplet ou étranger → null', () => {
    expect(parseBinanceTicker({ data: { e: '24hrTicker', s: 'BTCUSDT', c: 'abc' } })).toBeNull();
    expect(parseBinanceTicker({ result: null, id: 1 })).toBeNull();
  });
  it('Binance klines (enregistré)', () => {
    const raw = fx('binance-klines.json');
    const c = parseBinanceKlines(raw);
    expect(c).toHaveLength(raw.length);
    expect(c[0].time).toBe(raw[0][0] / 1000);
    expect(c[0].close).toBe(Number(raw[0][4]));
  });
  it('Yahoo GC=F 60 min (enregistré) : cotation DIFFÉRÉE et bougies valides', () => {
    const raw = fx('yahoo-gcf-60m.json');
    const { quote, candles } = parseYahooChart(raw);
    expect(quote!.nature).toBe('DIFFÉRÉ');
    expect(quote!.ticker).toBe('GC=F');
    expect(quote!.last).toBe(raw.chart.result[0].meta.regularMarketPrice);
    expect(candles.length).toBeGreaterThan(10);
    for (const k of candles) expect(k.high).toBeGreaterThanOrEqual(k.low);
  });
  it('réponse Yahoo vide → aucune cotation inventée', () => {
    expect(parseYahooChart({ chart: { result: null } }).quote).toBeNull();
  });
  it('agrégation 1 h → 4 h alignée UTC', () => {
    const h = (t: number, o: number, hi: number, lo: number, c: number) => ({ time: t * 3600, open: o, high: hi, low: lo, close: c, volume: 1 });
    const a = aggregate([h(0, 1, 2, 0.5, 1.5), h(1, 1.5, 3, 1, 2), h(3, 2, 2.5, 1.8, 2.2), h(4, 2.2, 2.3, 2, 2.1)], '4h');
    expect(a).toEqual([
      { time: 0, open: 1, high: 3, low: 0.5, close: 2.2, volume: 3 },
      { time: 14400, open: 2.2, high: 2.3, low: 2, close: 2.1, volume: 1 },
    ]);
  });
});

describe('catalogue et suffixes MT5', () => {
  const demo = ['XAUUSDm', 'BTCUSDm', 'USTECm', 'XAUUSD247m'];
  it('compte Standard (m) puis compte Cent (c)', () => {
    expect(detectSuffix(demo)).toBe('m');
    expect(resolveMt5('XAUUSD', demo, 'm')).toBe('XAUUSDm');
    expect(resolveMt5('XAUUSD', ['XAUUSDc', 'XAUUSDm'], detectSuffix(['XAUUSDc']))).toBe('XAUUSDc');
  });
  it('symbole absent → null (jamais de substitution)', () => {
    expect(resolveMt5('US500', demo, 'm')).toBeNull();
  });
});

describe('reconnexion et qualité du flux', () => {
  it('délais exponentiels plafonnés', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map((a) => backoffDelay(a))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });
  it('qualité', () => {
    expect(feedQuality(500, 1000)).toBe('bonne');
    expect(feedQuality(5000, 1000)).toBe('ralentie');
    expect(feedQuality(60000, 1000)).toBe('interrompue');
    expect(feedQuality(null, 1000)).toBe('inconnue');
  });
});

// ---------- fournisseur factice pour le routage ----------
class FakeProvider extends Provider {
  readonly label: string;
  readonly nature = 'TEMPS RÉEL' as const;
  readonly expectedEveryMs = 1000;
  subs: string[] = [];
  constructor(readonly id: 'mt5' | 'binance' | 'yahoo', public tickers: string[], up: boolean) {
    super();
    this.label = id;
    this.state = up ? 'connecté' : 'indisponible';
  }
  setUp(up: boolean) { this.setState(up ? 'connecté' : 'indisponible', ''); }
  push(ticker: string, last: number) {
    this.emit({ ticker, bid: last, ask: last, last, open: last, high: last, low: last, prevClose: last, change: 0, changePct: 0, volume: null, time: Date.now(), nature: 'TEMPS RÉEL' });
  }
  start() {}
  stop() {}
  resolve(t: string) { return this.tickers.includes(t + 'm') ? t + 'm' : this.tickers.includes(t) ? t : null; }
  setSubscriptions(n: string[]) { this.subs = n; }
  async history() { return []; }
  sourceLabel(n: string) { return `${this.id}:${n}`; }
}

describe('gestionnaire de flux : routage', () => {
  it('MT5 prioritaire ; repli sur Yahoo si MT5 tombe ; l’or n’a pas de remplaçant', () => {
    const mt5 = new FakeProvider('mt5', ['XAUUSDm', 'EURUSDm'], true);
    const yahoo = new FakeProvider('yahoo', ['EURUSD=X', 'GC=F'], true);
    const m = new FeedManager([mt5, yahoo], 'réel');
    m.start();
    const got: string[] = [];
    m.subscribe(['XAUUSD', 'EURUSD', 'GC=F'], (q) => got.push(`${q.symbol}@${q.source}`));
    expect(mt5.subs.sort()).toEqual(['EURUSDm', 'XAUUSDm']);
    mt5.push('EURUSDm', 1.09);
    expect(got).toContain('EURUSD@mt5:EURUSDm');

    mt5.setUp(false);
    const list = Object.fromEntries(m.listSymbols().map((s) => [s.symbol, s]));
    expect(list.EURUSD.source).toBe('yahoo:EURUSD=X');
    expect(list.XAUUSD.available).toBe(false); // jamais remplacé par GC=F
    expect(list['GC=F'].source).toBe('yahoo:GC=F');
    expect(yahoo.subs.sort()).toEqual(['EURUSD=X', 'GC=F']);
    m.stop();
  });
  it('mode démo : tout est marqué DÉMO', () => {
    const m = new FeedManager([], 'démo');
    m.start();
    expect(m.listSymbols().every((s) => s.nature === 'DÉMO')).toBe(true);
    expect(m.status().mode).toBe('démo');
    m.stop();
  });
});

// ---------- Binance : vrai WebSocket local, coupure et reconnexion ----------
const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const until = async (cond: () => boolean, ms = 8000) => {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('délai dépassé'); await new Promise((r) => setTimeout(r, 25)); }
};
const tickerMsg = (c: string) => JSON.stringify({ stream: 'btcusdt@ticker', data: { ...fx('binance-ticker.json').data, c, E: Date.now() } });

describe('Binance : coupure réseau et reconnexion automatique', () => {
  let wss: WebSocketServer | null = null;
  afterEach(() => { wss?.close(); wss = null; });

  it('serveur injoignable → « reconnexion » sans plantage, puis connexion dès que le serveur revient', async () => {
    const port = await freePort();
    const p = new BinanceProvider({ wsUrls: [`ws://127.0.0.1:${port}/stream`], baseDelayMs: 50, watchdogMs: 2000 });
    const prices: number[] = [];
    p.setHandlers((q) => prices.push(q.last), () => {});
    p.start();
    p.setSubscriptions(['BTCUSDT']);
    await until(() => p.status().state === 'reconnexion');
    expect(p.status().error).toBeTruthy();

    wss = new WebSocketServer({ port });
    wss.on('connection', (s) => s.send(tickerMsg('60000.5')));
    await until(() => prices.includes(60000.5));
    expect(p.status().state).toBe('connecté');

    // coupure : le serveur ferme toutes les connexions → reconnexion et nouveaux prix
    wss.removeAllListeners('connection');
    wss.on('connection', (s) => s.send(tickerMsg('61000.25')));
    wss.clients.forEach((c) => c.terminate());
    await until(() => prices.includes(61000.25));
    expect(p.status().reconnects).toBeGreaterThanOrEqual(2);
    p.stop();
  });

  it('flux muet → le chien de garde relance la connexion', async () => {
    const port = await freePort();
    let connections = 0;
    wss = new WebSocketServer({ port });
    wss.on('connection', () => { connections++; }); // n'envoie jamais rien
    const p = new BinanceProvider({ wsUrls: [`ws://127.0.0.1:${port}/stream`], baseDelayMs: 20, watchdogMs: 300 });
    p.setHandlers(() => {}, () => {});
    p.start();
    p.setSubscriptions(['BTCUSDT']);
    await until(() => connections >= 2, 5000);
    p.stop();
  });
});

describe('Yahoo : échec réseau puis rétablissement', () => {
  it('erreurs → reconnexion avec attente, puis cotation DIFFÉRÉE', async () => {
    vi.useFakeTimers();
    let fail = true;
    const fake = (async () => {
      if (fail) throw new Error('réseau indisponible');
      return { ok: true, json: async () => fx('yahoo-gcf-60m.json') };
    }) as unknown as typeof fetch;
    const y = new YahooProvider(fake, 20000);
    const got: string[] = [];
    y.setHandlers((q) => got.push(q.nature), () => {});
    y.start();
    y.setSubscriptions(['GC=F']);
    await vi.advanceTimersByTimeAsync(10);
    expect(y.status().state).toBe('reconnexion');
    expect(y.status().error).toBe('réseau indisponible');
    fail = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(y.status().state).toBe('connecté');
    expect(got).toContain('DIFFÉRÉ');
    y.stop();
    vi.useRealTimers();
  });
});

describe('pont MT5', () => {
  const src = readFileSync('bridge/mt5_bridge.py', 'utf8');
  it('sécurité : aucune fonction d’ordre dans le code du pont', () => {
    for (const f of ['order_send', 'order_check', 'positions_get', 'Close(', 'TRADE_ACTION']) expect(src).not.toContain(f);
  });
  const hasMt5 = spawnSync('python', ['-I', '-c', 'import MetaTrader5'], { encoding: 'utf8' }).status === 0;
  it.skipIf(!hasMt5)('intégration réelle : init + historique via le terminal MT5 ouvert', () => {
    const r = spawnSync('python', ['-I', 'bridge/mt5_bridge.py'], {
      input: '{"id":1,"cmd":"init"}\n{"id":2,"cmd":"history","symbol":"BTCUSDm","tf":"1h","count":5}\n', encoding: 'utf8', timeout: 60000,
    });
    const lines = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
    const init = lines.find((l) => l.id === 1);
    expect(init.ok).toBe(true);
    expect(init.data).not.toHaveProperty('login'); // le numéro de compte n'est pas transmis
    const hist = lines.find((l) => l.id === 2);
    if (init.data.symbols.includes('BTCUSDm')) {
      expect(hist.ok).toBe(true);
      expect(hist.data).toHaveLength(5);
    }
  }, 70000);
});

describe('outils de dessin : ancrage temps ↔ position', () => {
  const c = [0, 3600, 7200, 10800].map((t) => ({ time: t, open: 1, high: 1, low: 1, close: 1, volume: null }));
  it('aller-retour exact, y compris hors des données', () => {
    for (const t of [-7200, 0, 1800, 5400, 10800, 18000]) expect(logicalToTime(c, timeToLogical(c, t, '1h'), '1h')).toBeCloseTo(t, 6);
    expect(timeToLogical(c, 1800, '1h')).toBe(0.5);
    expect(timeToLogical(c, 18000, '1h')).toBe(5);
  });
});
