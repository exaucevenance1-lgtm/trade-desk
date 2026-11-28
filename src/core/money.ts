/**
 * Arithmétique monétaire déterministe.
 * Les volumes sont manipulés en nombre entier de « pas » pour éviter les pièges des flottants
 * (ex. 0,29 / 0,01 = 28,999999999999996 en JavaScript).
 */

/** Nombre de décimales d'un pas (0.01 → 2, 0.001 → 3, 1 → 0). */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || step <= 0) throw new Error(`pas invalide : ${step}`);
  const s = step.toString();
  if (s.includes('e-')) return Number(s.split('e-')[1]);
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
}

/** Arrondi à n décimales (demi vers le haut, symétrique), sans dérive binaire visible. */
export function roundTo(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9) / f;
}

/** Arrondi VERS LE BAS au multiple du pas (jamais au-dessus du risque voulu). */
export function floorToStep(x: number, step: number): number {
  const n = Math.floor(x / step + 1e-9);
  return roundTo(n * step, decimalsOf(step));
}

/** Arrondi au multiple le plus proche du pas (pour aligner un prix sur la taille du tick). */
export function roundToStep(x: number, step: number): number {
  return roundTo(Math.round(x / step) * step, decimalsOf(step));
}
