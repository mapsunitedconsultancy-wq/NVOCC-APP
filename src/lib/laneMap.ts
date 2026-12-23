/**
 * Fix 9 C1: drawing helpers for the world map on Shipments > Map. Pure functions (tested).
 * Equirectangular projection, latitude cut at 84N / 60S so the map uses the space well.
 */
export const MAP_W = 960;
export const MAP_H = 440;
const LAT_TOP = 84;
const LAT_BOTTOM = -60;

export function project(lon: number, lat: number): [number, number] {
  const x = ((lon + 180) / 360) * MAP_W;
  const clamped = Math.max(LAT_BOTTOM, Math.min(LAT_TOP, lat));
  const y = ((LAT_TOP - clamped) / (LAT_TOP - LAT_BOTTOM)) * MAP_H;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

/** SVG path for a GeoJSON Polygon / MultiPolygon geometry. A ring that jumps across the date line starts a new piece. */
export function geometryPath(geom: { type: string; coordinates: any } | null | undefined): string {
  if (!geom) return '';
  const polys: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let d = '';
  for (const poly of polys) {
    for (const ring of poly) {
      let prevLon: number | null = null;
      ring.forEach(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        const jump = prevLon !== null && Math.abs(lon - prevLon) > 180;
        d += `${i === 0 || jump ? 'M' : 'L'}${x},${y}`;
        prevLon = lon;
      });
      d += 'Z';
    }
  }
  return d;
}

/** Curved line between two ports (bends north of the straight line). */
export function lanePath(a: [number, number], b: [number, number]): string {
  const [x1, y1] = project(a[1], a[0]);
  const [x2, y2] = project(b[1], b[0]);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const cy = my - Math.min(80, dist * 0.25);
  return `M${x1},${y1} Q${Math.round(mx * 10) / 10},${Math.round(cy * 10) / 10} ${x2},${y2}`;
}

/** Line thickness by TEU: 1.5 px for the smallest lane up to 6 px for the biggest. */
export function laneWidth(teu: number, maxTeu: number): number {
  if (!maxTeu || maxTeu <= 0) return 1.5;
  return Math.round((1.5 + 4.5 * Math.min(1, Math.max(0, teu) / maxTeu)) * 10) / 10;
}

export const LANE_COLOURS: Record<string, string> = { Export: '#E88B2A', Import: '#38BDF8', 'Cross-trade': '#A78BFA' };
