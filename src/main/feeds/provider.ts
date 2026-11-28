/** Base commune des connecteurs : état, horodatage du dernier message, notifications. */
import type { FeedState, ProviderStatus } from '../../core/backoff';
import type { Candle, DataNature, Quote, Timeframe } from '../../core/feed';

export type ProviderQuote = Omit<Quote, 'symbol' | 'source'> & { ticker: string };

export abstract class Provider {
  abstract readonly id: 'mt5' | 'binance' | 'yahoo';
  abstract readonly label: string;
  abstract readonly nature: DataNature;
  /** Fréquence normale des messages, pour juger la qualité du flux. */
  abstract readonly expectedEveryMs: number;

  protected state: FeedState = 'déconnecté';
  protected detail = 'non démarré';
  protected error: string | null = null;
  protected lastMessageAt: number | null = null;
  protected reconnects = 0;
  private quoteCb: (q: ProviderQuote) => void = () => {};
  private statusCb: () => void = () => {};

  setHandlers(onQuote: (q: ProviderQuote) => void, onStatus: () => void) {
    this.quoteCb = onQuote;
    this.statusCb = onStatus;
  }

  status(): ProviderStatus {
    return { id: this.id, label: this.label, nature: this.nature, state: this.state, detail: this.detail,
      lastMessageAt: this.lastMessageAt, reconnects: this.reconnects, error: this.error };
  }

  /**
   * Peut recevoir des symboles (routage). Par défaut : tant que le connecteur n'est pas arrêté ou indisponible,
   * y compris pendant une (re)connexion — sinon un flux qui démarre ne recevrait jamais d'abonnement.
   * MT5 surcharge cette règle : il faut la liste des symboles du compte.
   */
  get ready() { return this.state !== 'déconnecté' && this.state !== 'indisponible'; }

  protected setState(state: FeedState, detail: string, error: string | null = null) {
    const changed = state !== this.state || detail !== this.detail || error !== this.error;
    this.state = state; this.detail = detail; this.error = error;
    if (changed) this.statusCb();
  }
  protected touch() { this.lastMessageAt = Date.now(); }
  protected emit(q: ProviderQuote) { this.touch(); this.quoteCb(q); }

  abstract start(): void;
  abstract stop(): void;
  /** Nom natif du symbole chez ce fournisseur, ou null s'il n'existe pas. */
  abstract resolve(ticker: string): string | null;
  abstract setSubscriptions(native: string[]): void;
  abstract history(native: string, tf: Timeframe, limit: number): Promise<Candle[]>;
  abstract sourceLabel(native: string): string;
}
