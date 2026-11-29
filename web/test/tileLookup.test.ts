import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PMTiles } from 'pmtiles';
import type { RangeResponse, Source } from 'pmtiles';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Geometry } from 'geojson';

import { setArchive } from '../src/coverage/archive';
import { primeCoverageData, resetCoverageData } from '../src/coverage/meta';
import type { CoverageMeta } from '../src/coverage/meta';
import {
  clearTileCache,
  getLookupContext,
  prefetchTilesFor,
  tierAt,
  tierAtCached,
} from '../src/coverage/tileLookup';
import type { LookupContext } from '../src/coverage/tileLookup';
import { sampleLine } from '../src/scoring/sample';

import fixturePoints from './fixtures/sample-points.json';

const dataDir = resolve(import.meta.dirname, '..', 'public', 'data');

/** Serves byte ranges out of memory so the suite needs no HTTP server. */
function bufferSource(path: string, key: string): Source {
  const buffer = readFileSync(path);
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return {
    getKey: () => key,
    getBytes: async (offset: number, length: number): Promise<RangeResponse> => {
      const slice = bytes.slice(offset, offset + length);
      return { data: slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
    },
  };
}

let ctx: LookupContext;

beforeAll(async () => {
  setArchive(new PMTiles(bufferSource(resolve(dataDir, 'sample-coverage.pmtiles'), 'sample')));
  const meta = JSON.parse(
    readFileSync(resolve(dataDir, 'sample-coverage.meta.json'), 'utf8'),
  ) as CoverageMeta;
  const footprint = JSON.parse(
    readFileSync(resolve(dataDir, 'sample-footprint.geojson'), 'utf8'),
  ) as { geometry: Geometry };
  resetCoverageData();
  primeCoverageData({ meta, footprint: footprint.geometry });
  ctx = await getLookupContext();
});

beforeEach(() => {
  clearTileCache();
});

describe('lookup context', () => {
  it('takes the analysis zoom and layer name from the pipeline metadata', () => {
    expect(ctx.zoom).toBe(12);
    expect(ctx.layerName).toBe('coverage');
  });
});

describe('tierAt', () => {
  for (const point of fixturePoints.points) {
    for (const [provider, byEnv] of Object.entries(point.expect)) {
      for (const [environment, expected] of Object.entries(byEnv)) {
        it(`reports ${String(expected)} for ${provider}/${environment} at ${point.name}`, async () => {
          expect(await tierAt(point.lon, point.lat, provider, environment, ctx)).toBe(expected);
        });
      }
    }
  }

  it('distinguishes an in-footprint dead zone from unloaded data', async () => {
    const empty = fixturePoints.points.find((p) => p.name === 'empty')!;
    const outside = fixturePoints.points.find((p) => p.name === 'outside')!;
    // The archive omits the tile under 'empty' entirely, which must still read as no coverage.
    expect(await tierAt(empty.lon, empty.lat, 'alpha', 'vehicle', ctx)).toBe(0);
    expect(await tierAt(outside.lon, outside.lat, 'alpha', 'vehicle', ctx)).toBeNull();
  });

  it('reads a lower tier for in-vehicle than for outdoor where the data says so', async () => {
    const tier3 = fixturePoints.points.find((p) => p.name === 'tier3')!;
    const outdoor = await tierAt(tier3.lon, tier3.lat, 'alpha', 'outdoor', ctx);
    const vehicle = await tierAt(tier3.lon, tier3.lat, 'alpha', 'vehicle', ctx);
    expect(outdoor).toBe(3);
    expect(vehicle).toBe(0);
  });
});

describe('prefetchTilesFor and tierAtCached', () => {
  it('scores every sample of the fixture line after a single prefetch', async () => {
    const samples = sampleLine(fixturePoints.line as GeoJSON.LineString, 500);
    await prefetchTilesFor(samples, ctx);
    const tiers = samples.map((s) => tierAtCached(s.lon, s.lat, 'alpha', 'outdoor', ctx));
    expect(tiers).toHaveLength(samples.length);
    expect(tiers.every((t) => t !== null)).toBe(true);
    expect(new Set(tiers)).toEqual(new Set([4, 3]));
  });

  it('refuses to guess when the caller skipped the prefetch', () => {
    const tier4 = fixturePoints.points.find((p) => p.name === 'tier4')!;
    expect(() => tierAtCached(tier4.lon, tier4.lat, 'alpha', 'outdoor', ctx)).toThrow(
      /never prefetched/,
    );
  });

  it('returns null outside the footprint without touching the tile cache', () => {
    const outside = fixturePoints.points.find((p) => p.name === 'outside')!;
    expect(tierAtCached(outside.lon, outside.lat, 'alpha', 'outdoor', ctx)).toBeNull();
  });
});

describe('tile fetching', () => {
  it('shares one range request between concurrent lookups of the same tile', async () => {
    const real = new PMTiles(bufferSource(resolve(dataDir, 'sample-coverage.pmtiles'), 'count'));
    let calls = 0;
    const counting = {
      getHeader: () => real.getHeader(),
      getZxy: (z: number, x: number, y: number, signal?: AbortSignal) => {
        calls += 1;
        return real.getZxy(z, x, y, signal);
      },
    } as unknown as PMTiles;
    setArchive(counting);
    clearTileCache();

    const tier4 = fixturePoints.points.find((p) => p.name === 'tier4')!;
    // Same point, two providers, two environments: one tile, so one range request.
    await Promise.all([
      tierAt(tier4.lon, tier4.lat, 'alpha', 'vehicle', ctx),
      tierAt(tier4.lon, tier4.lat, 'alpha', 'outdoor', ctx),
      tierAt(tier4.lon, tier4.lat, 'beta', 'vehicle', ctx),
      tierAt(tier4.lon, tier4.lat, 'beta', 'outdoor', ctx),
    ]);
    expect(calls).toBe(1);

    setArchive(new PMTiles(bufferSource(resolve(dataDir, 'sample-coverage.pmtiles'), 'sample')));
    clearTileCache();
  });

  it('does not refetch a tile that is already cached', async () => {
    const real = new PMTiles(bufferSource(resolve(dataDir, 'sample-coverage.pmtiles'), 'count2'));
    let calls = 0;
    const counting = {
      getHeader: () => real.getHeader(),
      getZxy: (z: number, x: number, y: number, signal?: AbortSignal) => {
        calls += 1;
        return real.getZxy(z, x, y, signal);
      },
    } as unknown as PMTiles;
    setArchive(counting);
    clearTileCache();

    const tier4 = fixturePoints.points.find((p) => p.name === 'tier4')!;
    await tierAt(tier4.lon, tier4.lat, 'alpha', 'vehicle', ctx);
    await tierAt(tier4.lon, tier4.lat, 'alpha', 'vehicle', ctx);
    expect(calls).toBe(1);

    setArchive(new PMTiles(bufferSource(resolve(dataDir, 'sample-coverage.pmtiles'), 'sample')));
    clearTileCache();
  });
});
