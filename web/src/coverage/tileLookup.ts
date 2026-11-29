import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon } from 'geojson';
import { PbfReader } from 'pbf';

import { lngLatToTileLocal, tileForPoint } from '../scoring/sample';
import type { Sample } from '../scoring/types';
import { getArchive } from './archive';
import { loadCoverageData } from './meta';

const CONCURRENCY_CAP = 8;

// A 1,500 mile route needs roughly 400 analysis-zoom tiles, so this holds several routes'
// worth before anything is evicted.
const CACHE_CAP = 4000;

/** Everything a lookup needs that comes from the pipeline rather than from code. */
export interface LookupContext {
  zoom: number;
  layerName: string;
  footprint: Polygon | MultiPolygon;
}

type Ring = { x: number; y: number }[];

const tileCache = new Map<string, VectorTile | null>();
/** Shares one range request between a prefetch and a hover asking for the same tile. */
const inFlight = new Map<string, Promise<void>>();
/** Tiles the current scoring pass still needs, which eviction must never touch. */
let pinned = new Set<string>();

function tileKey(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}`;
}

export function clearTileCache(): void {
  tileCache.clear();
  inFlight.clear();
  pinned = new Set();
}

function remember(key: string, tile: VectorTile | null): void {
  tileCache.set(key, tile);
  if (tileCache.size <= CACHE_CAP) return;
  for (const candidate of tileCache.keys()) {
    if (tileCache.size <= CACHE_CAP) break;
    if (!pinned.has(candidate)) tileCache.delete(candidate);
  }
}

export async function getLookupContext(): Promise<LookupContext> {
  const { meta, footprint } = await loadCoverageData();
  return {
    zoom: meta.analysisZoom,
    layerName: meta.layerName,
    footprint: footprint as Polygon | MultiPolygon,
  };
}

async function fetchTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal,
): Promise<void> {
  const key = tileKey(z, x, y);
  if (tileCache.has(key)) return;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const pending = (async () => {
    try {
      const range = await getArchive().getZxy(z, x, y, signal);
      // An absent tile is a real answer, not a failure: the archive omits empty tiles.
      remember(key, range ? new VectorTile(new PbfReader(range.data)) : null);
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, pending);
  return pending;
}

export async function prefetchTilesFor(
  samples: Sample[],
  ctx: LookupContext,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const wanted = new Set<string>();
  const needed = new Set<string>();
  for (const s of samples) {
    const { x, y } = tileForPoint(s.lon, s.lat, ctx.zoom);
    const key = tileKey(ctx.zoom, x, y);
    wanted.add(key);
    if (!tileCache.has(key)) needed.add(key);
  }
  pinned = wanted;

  const keys = [...needed];
  let cursor = 0;
  let done = 0;
  const worker = async () => {
    while (cursor < keys.length) {
      if (signal?.aborted) return;
      const [z, x, y] = keys[cursor++].split('/').map(Number);
      await fetchTile(z, x, y, signal);
      done += 1;
      onProgress?.(done, keys.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY_CAP, keys.length) }, worker));
  onProgress?.(keys.length, keys.length);
}

function raycast(px: number, py: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const { x: xi, y: yi } = ring[i];
    const { x: xj, y: yj } = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function insideClassified(px: number, py: number, polygons: Ring[][]): boolean {
  for (const rings of polygons) {
    if (!raycast(px, py, rings[0])) continue;
    let inHole = false;
    for (let h = 1; h < rings.length; h++) {
      if (raycast(px, py, rings[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Tier from the cached tile. The caller must already have established that the point is inside
 * the data footprint, so every miss here means no coverage rather than no data.
 */
function tierFromCache(
  lon: number,
  lat: number,
  provider: string,
  environment: string,
  ctx: LookupContext,
): number {
  const { x, y } = tileForPoint(lon, lat, ctx.zoom);
  const key = tileKey(ctx.zoom, x, y);
  if (!tileCache.has(key)) {
    throw new Error(`tile ${key} was never prefetched; call prefetchTilesFor first`);
  }

  const tile = tileCache.get(key);
  if (!tile) return 0;
  const layer = tile.layers[ctx.layerName];
  if (!layer) return 0;

  const local = lngLatToTileLocal(lon, lat, ctx.zoom, x, y, layer.extent);
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    if (feature.type !== 3) continue;
    if (feature.properties.provider !== provider) continue;
    if (feature.properties.env !== environment) continue;

    const [minX, minY, maxX, maxY] = feature.bbox();
    if (local.x < minX || local.x > maxX || local.y < minY || local.y > maxY) continue;

    if (insideClassified(local.x, local.y, classifyRings(feature.loadGeometry()) as Ring[][])) {
      return Number(feature.properties.tier);
    }
  }
  return 0;
}

/** null means no coverage data is loaded here, which is not the same as tier 0. */
export function tierAtCached(
  lon: number,
  lat: number,
  provider: string,
  environment: string,
  ctx: LookupContext,
): number | null {
  if (!booleanPointInPolygon([lon, lat], ctx.footprint)) return null;
  return tierFromCache(lon, lat, provider, environment, ctx);
}

/** Lazy single-point lookup for hover, which cannot prefetch ahead of the cursor. */
export async function tierAt(
  lon: number,
  lat: number,
  provider: string,
  environment: string,
  context?: LookupContext,
  signal?: AbortSignal,
): Promise<number | null> {
  const ctx = context ?? (await getLookupContext());
  if (!booleanPointInPolygon([lon, lat], ctx.footprint)) return null;
  const { x, y } = tileForPoint(lon, lat, ctx.zoom);
  await fetchTile(ctx.zoom, x, y, signal);
  return tierFromCache(lon, lat, provider, environment, ctx);
}
