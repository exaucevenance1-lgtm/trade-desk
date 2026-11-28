/**
 * Conversions de devises.
 * - USC (cent de dollar, comptes Exness Cent) : 1 USD = 100 USC, exact.
 * - XOF (franc CFA UEMOA) : parité fixe 1 EUR = 655,957 XOF, exacte (accord de coopération monétaire).
 * - Toute autre conversion exige un taux fourni (fournisseur de données ou saisie manuelle).
 *   Si aucun chemin n'existe, la conversion renvoie `null` : le calcul appelant doit se déclarer INCOMPLET.
 */

export type Currency = string; // code ISO 4217 (USD, EUR, JPY…) ou « USC »

export const XOF_PER_EUR = 655.957;
export const USC_PER_USD = 100;

export interface Rate {
  /** Paire « BASEQUOTE », ex. EURUSD = combien de USD pour 1 EUR. */
  pair: string;
  value: number;
  source: string;
  /** Horodatage ISO de la valeur ; `undefined` pour une parité fixe. */
  asOf?: string;
}

export interface Conversion {
  value: number;
  /** Description lisible du chemin suivi, ex. « JPY → USD (1/USDJPY 150) ». */
  path: string[];
  sources: string[];
}

type Edge = { to: Currency; factor: number; label: string; source: string };

function buildGraph(rates: Rate[]): Map<Currency, Edge[]> {
  const g = new Map<Currency, Edge[]>();
  const add = (a: Currency, b: Currency, f: number, label: string, source: string) => {
    if (!g.has(a)) g.set(a, []);
    g.get(a)!.push({ to: b, factor: f, label, source });
  };
  const link = (a: Currency, b: Currency, f: number, label: string, source: string) => {
    add(a, b, f, `${a} → ${b} (${label})`, source);
    add(b, a, 1 / f, `${b} → ${a} (1/${label})`, source);
  };
  link('USD', 'USC', USC_PER_USD, '1 USD = 100 USC', 'parité fixe compte Cent');
  link('EUR', 'XOF', XOF_PER_EUR, '1 EUR = 655,957 XOF', 'parité fixe BCEAO');
  for (const r of rates) {
    if (!(r.value > 0) || r.pair.length !== 6) continue;
    link(r.pair.slice(0, 3), r.pair.slice(3), r.value, `${r.pair} ${r.value}`, r.source);
  }
  return g;
}

/** Convertit `amount` de `from` vers `to` par le chemin le plus court (au plus 4 étapes). */
export function convert(amount: number, from: Currency, to: Currency, rates: Rate[] = []): Conversion | null {
  if (from === to) return { value: amount, path: [], sources: [] };
  const g = buildGraph(rates);
  // parcours en largeur : chemin le plus court = moins d'arrondis cumulés
  const queue: { cur: Currency; factor: number; path: string[]; sources: string[] }[] = [
    { cur: from, factor: 1, path: [], sources: [] },
  ];
  const seen = new Set<Currency>([from]);
  while (queue.length) {
    const n = queue.shift()!;
    if (n.path.length >= 4) continue;
    for (const e of g.get(n.cur) ?? []) {
      if (seen.has(e.to)) continue;
      const next = { cur: e.to, factor: n.factor * e.factor, path: [...n.path, e.label], sources: [...n.sources, e.source] };
      if (e.to === to) return { value: amount * next.factor, path: next.path, sources: [...new Set(next.sources)] };
      seen.add(e.to);
      queue.push(next);
    }
  }
  return null;
}
