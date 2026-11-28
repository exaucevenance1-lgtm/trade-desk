/**
 * Carte du monde en points : terres « Natural Earth 110m » (paquet world-atlas, licence ISC),
 * échantillonnées sur une grille régulière (test point-dans-polygone, projection équirectangulaire).
 * Calculée une seule fois puis mise en cache.
 */
import { feature } from 'topojson-client';
import land from 'world-atlas/land-110m.json';

type Ring = [number, number][];
let cache: [number, number][] | null = null;

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function worldDots(step = 2.5, latMax = 72, latMin = -56): [number, number][] {
  if (cache) return cache;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const topo = land as any;
  const geo = feature(topo, topo.objects.land) as unknown as { features: { geometry: { type: string; coordinates: unknown } }[] };
  const polys: Ring[][] = [];
  for (const f of geo.features) {
    const g = f.geometry;
    if (g.type === 'Polygon') polys.push(g.coordinates as Ring[]);
    else if (g.type === 'MultiPolygon') polys.push(...(g.coordinates as Ring[][]));
  }
  const out: [number, number][] = [];
  for (let lat = latMax; lat >= latMin; lat -= step) {
    for (let lon = -180 + step / 2; lon < 180; lon += step) {
      if (polys.some((p) => inRing(lon, lat, p[0]) && !p.slice(1).some((h) => inRing(lon, lat, h)))) out.push([lon, lat]);
    }
  }
  cache = out;
  return out;
}
