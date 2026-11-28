/** Formatage français, chiffres tabulaires. Aucune valeur manquante n'est remplacée par 0 : on affiche « — ». */

const nf = new Map<string, Intl.NumberFormat>();
function f(min: number, max: number) {
  const k = `${min}-${max}`;
  let x = nf.get(k);
  if (!x) { x = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max }); nf.set(k, x); }
  return x;
}

export const DASH = '—';
const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

export function fmtNum(n: number | null | undefined, digits = 2, minDigits = digits): string {
  return ok(n) ? f(minDigits, digits).format(n) : DASH;
}
export const fmtPrice = (n: number | null | undefined, digits: number) => fmtNum(n, digits);

export function fmtSigned(n: number | null | undefined, digits = 2): string {
  if (!ok(n)) return DASH;
  return (n > 0 ? '+' : n < 0 ? '−' : '') + f(digits, digits).format(Math.abs(n));
}
export function fmtPct(n: number | null | undefined, digits = 2, signed = true): string {
  if (!ok(n)) return DASH;
  return (signed ? fmtSigned(n, digits) : fmtNum(n, digits)) + ' %';
}

/** Montant en devise du compte ; pour USC on ajoute l'équivalent en dollars. */
export function fmtMoney(n: number | null | undefined, ccy: string, digits = 2): string {
  if (!ok(n)) return DASH;
  return `${fmtNum(n, digits)} ${ccy}`;
}
export function uscToUsd(n: number | null | undefined): string {
  return ok(n) ? `≈ ${fmtNum(n / 100, 2)} $` : DASH;
}

export function fmtLots(n: number | null | undefined): string {
  return ok(n) ? f(2, 2).format(n) : DASH;
}

/** Compte à rebours « 2 j 03:14:07 » / « 03:14:07 ». */
export function fmtCountdown(ms: number | null | undefined): string {
  if (!ok(ms)) return DASH;
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d > 0 ? `${d} j ` : ''}${p(h)}:${p(m)}:${p(sec)}`;
}

/** Fuseau d'affichage : celui choisi dans les paramètres, sinon celui de Windows (lu au démarrage). */
export const systemTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const userTimeZone = (() => {
  try {
    const v = JSON.parse(localStorage.getItem('tradedesk:timezone') ?? 'null');
    if (typeof v === 'string' && v) { new Intl.DateTimeFormat('fr-FR', { timeZone: v }); return v; }
  } catch { /* fuseau invalide : celui du système */ }
  return systemTimeZone;
})();

export function fmtTime(d: Date | number | null | undefined, tz = userTimeZone, seconds = false): string {
  if (d === null || d === undefined) return DASH;
  return new Intl.DateTimeFormat('fr-FR', { timeZone: tz, hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
    .format(d);
}
export function fmtDay(d: Date | number | null | undefined, tz = userTimeZone): string {
  if (d === null || d === undefined) return DASH;
  return new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short' }).format(d);
}

export const toneOf = (n: number | null | undefined) => (!ok(n) || n === 0 ? 'text-fg-muted' : n > 0 ? 'text-up' : 'text-down');
