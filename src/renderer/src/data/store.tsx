/**
 * État global de l'interface : cotations, sources et état des flux, navigation, réglages du compte.
 */
import type { Quote } from '@core/feed';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { load, usePersistent } from '../lib/storage';
import { client, type FeedMode, type FeedStatus, type FeedSymbol } from './client';

export type PageId =
  | 'dashboard' | 'markets' | 'charts' | 'calculator' | 'alerts' | 'sessions'
  | 'calendar' | 'positions' | 'journal' | 'risk' | 'settings';

export interface AccountProfile {
  id: string;
  name: string;
  broker: string;
  accountType: string;
  currency: string; // USC pour un compte Cent
  balance: number | null; // jamais inventé : saisi par l'utilisateur
  leverage: number | null;
}

export interface RiskSettings {
  maxRiskPerTradePct: number;
  maxDailyLossPct: number;
  maxWeeklyLossPct: number;
  maxOpenPositions: number;
  maxTotalOpenRiskPct: number;
  minRR: number;
}

export const DEFAULT_PROFILE: AccountProfile = {
  id: 'cent-1', name: 'Exness Standard Cent', broker: 'Exness', accountType: 'Standard Cent',
  currency: 'USC', balance: null, leverage: null,
};
/** Valeurs de départ prudentes, modifiables par l'utilisateur (ce sont des réglages, pas des résultats). */
export const DEFAULT_RISK: RiskSettings = {
  maxRiskPerTradePct: 2, maxDailyLossPct: 5, maxWeeklyLossPct: 10, maxOpenPositions: 3, maxTotalOpenRiskPct: 6, minRR: 1.5,
};

interface Store {
  quotes: Record<string, Quote>;
  symbols: FeedSymbol[];
  status: FeedStatus | null;
  setMode: (m: FeedMode) => Promise<void>;
  version: string;
  mode: 'electron' | 'navigateur';
  lastUpdate: number | null;
  page: PageId;
  setPage: (p: PageId) => void;
  symbol: string;
  setSymbol: (s: string) => void;
  openChart: (s: string) => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [symbols, setSymbols] = useState<FeedSymbol[]>([]);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [version, setVersion] = useState('');
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [page, setPage] = usePersistent<PageId>('page', 'dashboard');
  const [symbol, setSymbol] = usePersistent<string>('symbol', 'XAUUSD');
  const pending = useRef<Record<string, Quote>>({});

  const refreshSymbols = useCallback(async () => {
    const list = await client.symbols();
    setSymbols(list);
    // une cotation d'une source qui n'est plus celle du symbole est retirée (jamais de mélange de sources)
    setQuotes((prev) => Object.fromEntries(Object.entries(prev).filter(([s, q]) => list.find((x) => x.symbol === s)?.source === q.source)));
    await client.subscribe(list.filter((s) => s.available).map((s) => s.symbol));
  }, []);

  useEffect(() => {
    let raf = 0;
    const offQ = client.onQuote((q) => {
      pending.current[q.symbol] = q;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        const batch = pending.current;
        pending.current = {};
        setQuotes((prev) => ({ ...prev, ...batch }));
        setLastUpdate(Date.now());
      });
    });
    const offS = client.onStatus(setStatus);
    const offY = client.onSymbolsChanged(() => void refreshSymbols());
    void (async () => {
      setVersion((await client.info()).version);
      setStatus(await client.status());
      await refreshSymbols();
    })();
    return () => { offQ(); offS(); offY(); cancelAnimationFrame(raf); };
  }, [refreshSymbols]);

  const setMode = useCallback(async (m: FeedMode) => {
    setQuotes({});
    setStatus(await client.setMode(m));
    await refreshSymbols();
  }, [refreshSymbols]);

  const value = useMemo<Store>(() => ({
    quotes, symbols, status, setMode, version, mode: client.mode, lastUpdate, page, setPage, symbol, setSymbol,
    openChart: (s: string) => { setSymbol(s); setPage('charts'); },
  }), [quotes, symbols, status, setMode, version, lastUpdate, page, setPage, symbol, setSymbol]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider manquant');
  return s;
}

export interface ProfilesState { activeId: string; list: AccountProfile[] }

/** Profils de compte (plusieurs comptes, devises et soldes). Reprend l'ancien profil unique s'il existe. */
export function useProfiles() {
  return usePersistent<ProfilesState>('profiles', (() => {
    const legacy = load<AccountProfile>('profile', DEFAULT_PROFILE);
    return { activeId: legacy.id, list: [legacy] };
  })());
}

/** Profil actif + modification de ce profil (API inchangée pour les écrans existants). */
export function useProfile(): [AccountProfile, (v: AccountProfile | ((p: AccountProfile) => AccountProfile)) => void] {
  const [st, setSt] = useProfiles();
  const active = st.list.find((p) => p.id === st.activeId) ?? st.list[0] ?? DEFAULT_PROFILE;
  const set = useCallback((v: AccountProfile | ((p: AccountProfile) => AccountProfile)) => setSt((s) => {
    const cur = s.list.find((p) => p.id === s.activeId) ?? s.list[0] ?? DEFAULT_PROFILE;
    const next = typeof v === 'function' ? v(cur) : v;
    return { ...s, list: s.list.some((p) => p.id === cur.id) ? s.list.map((p) => (p.id === cur.id ? next : p)) : [next] };
  }), [setSt]);
  return [active, set];
}
export const useRiskSettings = () => usePersistent<RiskSettings>('risk', DEFAULT_RISK);

/** Instrument de calcul (XAUUSDc…) → symbole de cotation (XAUUSD). */
export const quoteSymbolOf = (instrument: string) => instrument.replace(/[cm]$/, '');

/** Âge d'une cotation en ms (heure du dernier prix, pas de réception). */
export const quoteAge = (q: Quote | undefined, now = Date.now()) => (q ? now - q.time : null);
