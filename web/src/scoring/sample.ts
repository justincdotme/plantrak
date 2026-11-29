import type { LineString } from 'geojson';
import type { Sample } from './types.ts';

const EARTH_RADIUS_M = 6_371_008.8;
const METERS_PER_MILE = 1609.344;

function haversineM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

export function sampleLine(line: LineString, intervalMeters: number): Sample[] {
  const coords = line.coordinates;
  if (coords.length < 2) {
    throw new Error('a route needs at least two coordinates');
  }

  const cumulative = [0];
  for (let i = 0; i < coords.length - 1; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[i + 1];
    cumulative.push(cumulative[i] + haversineM(lon1, lat1, lon2, lat2));
  }
  const total = cumulative[cumulative.length - 1];
  if (total <= 0) {
    throw new Error('route has zero length');
  }

  const samples: Sample[] = [];
  let segment = 0;
  const steps = Math.floor(total / intervalMeters);

  for (let step = 0; step <= steps; step++) {
    const target = step * intervalMeters;
    while (segment < coords.length - 2 && cumulative[segment + 1] < target) {
      segment++;
    }
    const span = cumulative[segment + 1] - cumulative[segment];
    const frac = span <= 0 ? 0 : (target - cumulative[segment]) / span;
    const [lon1, lat1] = coords[segment];
    const [lon2, lat2] = coords[segment + 1];
    samples.push({
      lon: lon1 + (lon2 - lon1) * frac,
      lat: lat1 + (lat2 - lat1) * frac,
      mile: target / METERS_PER_MILE,
    });
  }

  if (total - steps * intervalMeters > 1e-6) {
    const [lon, lat] = coords[coords.length - 1];
    samples.push({ lon, lat, mile: total / METERS_PER_MILE });
  }

  return samples;
}

export function tileForPoint(
  lon: number,
  lat: number,
  z: number,
): { x: number; y: number } {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = Math.floor(
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * n,
  );
  return { x, y };
}

export function lngLatToTileLocal(
  lng: number,
  lat: number,
  z: number,
  x: number,
  y: number,
  extent: number,
): { x: number; y: number } {
  const n = 2 ** z;
  const wx = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const wy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { x: (wx - x) * extent, y: (wy - y) * extent };
}
