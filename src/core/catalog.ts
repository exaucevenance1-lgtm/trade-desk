/**
 * Catalogue des symboles affichés et de leurs sources, par ordre de préférence.
 * Règle : on ne remplace JAMAIS un instrument par un autre (ex. l'or au comptant XAUUSD par le contrat à terme GC=F,
 * ou BTCUSD d'Exness par BTCUSDT de Binance). Chaque instrument a son propre symbole et sa source visible.
 */
import type { Category } from './feed';

export type ProviderId = 'mt5' | 'binance' | 'yahoo' | 'demo';

export interface Route { provider: Exclude<ProviderId, 'demo'>; ticker: string }

export interface CatalogEntry {
  symbol: string;
  name: string;
  category: Category;
  digits: number;
  routes: Route[];
  note?: string;
}

export const CATALOG: CatalogEntry[] = [
  { symbol: 'XAUUSD', name: 'Or / Dollar US', category: 'Métaux', digits: 2, routes: [{ provider: 'mt5', ticker: 'XAUUSD' }] },
  { symbol: 'BTCUSD', name: 'Bitcoin / Dollar US', category: 'Crypto', digits: 2, routes: [{ provider: 'mt5', ticker: 'BTCUSD' }] },
  { symbol: 'XAGUSD', name: 'Argent / Dollar US', category: 'Métaux', digits: 3, routes: [{ provider: 'mt5', ticker: 'XAGUSD' }] },
  { symbol: 'ETHUSD', name: 'Ethereum / Dollar US', category: 'Crypto', digits: 2, routes: [{ provider: 'mt5', ticker: 'ETHUSD' }] },
  { symbol: 'BTCUSDT', name: 'Bitcoin / Tether (Binance)', category: 'Crypto', digits: 2, routes: [{ provider: 'binance', ticker: 'BTCUSDT' }],
    note: 'Prix de la bourse Binance : différent du BTCUSD de votre courtier.' },
  { symbol: 'ETHUSDT', name: 'Ethereum / Tether (Binance)', category: 'Crypto', digits: 2, routes: [{ provider: 'binance', ticker: 'ETHUSDT' }] },
  { symbol: 'EURUSD', name: 'Euro / Dollar US', category: 'Forex', digits: 5, routes: [{ provider: 'mt5', ticker: 'EURUSD' }, { provider: 'yahoo', ticker: 'EURUSD=X' }] },
  { symbol: 'GBPUSD', name: 'Livre / Dollar US', category: 'Forex', digits: 5, routes: [{ provider: 'mt5', ticker: 'GBPUSD' }, { provider: 'yahoo', ticker: 'GBPUSD=X' }] },
  { symbol: 'USDJPY', name: 'Dollar US / Yen', category: 'Forex', digits: 3, routes: [{ provider: 'mt5', ticker: 'USDJPY' }, { provider: 'yahoo', ticker: 'JPY=X' }] },
  { symbol: 'NAS100', name: 'NASDAQ 100', category: 'Indices', digits: 2, routes: [{ provider: 'mt5', ticker: 'USTEC' }, { provider: 'yahoo', ticker: '^NDX' }] },
  { symbol: 'SPX500', name: 'S&P 500', category: 'Indices', digits: 2, routes: [{ provider: 'mt5', ticker: 'US500' }, { provider: 'yahoo', ticker: '^GSPC' }] },
  { symbol: 'US30', name: 'Dow Jones', category: 'Indices', digits: 1, routes: [{ provider: 'mt5', ticker: 'US30' }, { provider: 'yahoo', ticker: '^DJI' }] },
  { symbol: 'DE40', name: 'DAX', category: 'Indices', digits: 1, routes: [{ provider: 'mt5', ticker: 'DE30' }, { provider: 'yahoo', ticker: '^GDAXI' }],
    note: 'Chez Exness le DAX 40 s’appelle DE30.' },
  { symbol: 'UKOIL', name: 'Pétrole Brent', category: 'Matières premières', digits: 3, routes: [{ provider: 'mt5', ticker: 'UKOIL' }, { provider: 'yahoo', ticker: 'BZ=F' }] },
  { symbol: 'GC=F', name: 'Or — contrat à terme COMEX', category: 'Métaux', digits: 1, routes: [{ provider: 'yahoo', ticker: 'GC=F' }],
    note: 'Contrat à terme, ≈ 45–60 $ au-dessus de l’or au comptant : ne pas l’utiliser comme prix XAUUSD.' },
];

/**
 * Nom MT5 réel d'un symbole sur le compte : le suffixe dépend du type de compte
 * (Exness : « c » Cent, « m » Standard, aucun pour d'autres). Préférence au suffixe du compte détecté.
 */
export function resolveMt5(base: string, available: string[], preferredSuffix?: string): string | null {
  const set = new Set(available);
  const order = [preferredSuffix, 'c', 'm', '', 'z'].filter((s, i, a) => s !== undefined && a.indexOf(s) === i) as string[];
  for (const suf of order) if (set.has(base + suf)) return base + suf;
  return null;
}

/** Suffixe du compte, déduit du symbole de l'or (XAUUSDc → « c »). */
export function detectSuffix(available: string[]): string | undefined {
  for (const suf of ['c', 'm', '']) if (available.includes('XAUUSD' + suf)) return suf;
  return undefined;
}
