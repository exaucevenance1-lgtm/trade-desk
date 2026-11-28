/** Délai de reconnexion exponentiel plafonné : 1 s, 2 s, 4 s, 8 s, 16 s, 30 s, 30 s… */
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30000): number {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
}

export type FeedState = 'connecté' | 'connexion' | 'reconnexion' | 'déconnecté' | 'indisponible';

export interface ProviderStatus {
  id: string;
  label: string;
  nature: string;
  state: FeedState;
  detail: string;
  lastMessageAt: number | null;
  reconnects: number;
  error: string | null;
}

/** Qualité du flux à partir de l'âge du dernier message (ms). */
export function feedQuality(ageMs: number | null, expectedEveryMs: number): 'bonne' | 'ralentie' | 'interrompue' | 'inconnue' {
  if (ageMs === null) return 'inconnue';
  if (ageMs <= expectedEveryMs * 3) return 'bonne';
  if (ageMs <= expectedEveryMs * 12) return 'ralentie';
  return 'interrompue';
}
