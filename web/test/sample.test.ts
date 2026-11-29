import { describe, it, expect } from 'vitest';
import { sampleLine, tileForPoint, lngLatToTileLocal } from '../src/scoring/sample.ts';
import type { LineString } from 'geojson';

const METERS_PER_MILE = 1609.344;
const EARTH_RADIUS_M = 6_371_008.8;

/** Due-north from the origin, with vertices every ~0.001 deg for interpolation accuracy. */
function meridianLine(lengthMeters: number): LineString {
  const degreesPerMeter = 1 / (EARTH_RADIUS_M * Math.PI / 180);
  const totalDegrees = lengthMeters * degreesPerMeter;
  const stepDeg = 0.001;
  const steps = Math.ceil(totalDegrees / stepDeg);
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const lat = Math.min(i * stepDeg, totalDegrees);
    coords.push([0, lat]);
  }
  return { type: 'LineString', coordinates: coords };
}

describe('sampleLine', () => {
  it('samples a 10,000 m due-north line at 500 m spacing yielding 21 points', () => {
    const line = meridianLine(10_000);
    const samples = sampleLine(line, 500);
    expect(samples.length).toBe(21);
    expect(samples[0].mile).toBeCloseTo(0, 5);
    expect(samples[samples.length - 1].mile).toBeCloseTo(10_000 / METERS_PER_MILE, 3);
  });

  it('appends the final vertex when the remainder exceeds 1e-6 m', () => {
    const line = meridianLine(10_250);
    const samples = sampleLine(line, 500);
    // floor(10250/500) = 20 regular samples (k=0..20) + 1 final vertex = 22
    expect(samples.length).toBe(22);
    expect(samples[samples.length - 1].mile).toBeCloseTo(10_250 / METERS_PER_MILE, 3);
  });

  it('produces uniform spacing between regular samples', () => {
    const line = meridianLine(10_000);
    const samples = sampleLine(line, 500);
    for (let i = 1; i < samples.length; i++) {
      const gap = (samples[i].mile - samples[i - 1].mile) * METERS_PER_MILE;
      expect(gap).toBeCloseTo(500, 0);
    }
  });

  it('follows a bend rather than cutting straight', () => {
    // L-shaped line: east then north
    const line: LineString = {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [0.05, 0],
        [0.05, 0.05],
      ],
    };
    const samples = sampleLine(line, 500);
    // The first few samples should have lat close to 0 (heading east),
    // then later samples should have lon close to 0.05 (heading north).
    const firstSample = samples[0];
    expect(firstSample.lat).toBeCloseTo(0, 3);
    const lastSample = samples[samples.length - 1];
    expect(lastSample.lon).toBeCloseTo(0.05, 3);
    expect(lastSample.lat).toBeCloseTo(0.05, 3);
  });

  it('throws on fewer than two coordinates', () => {
    expect(() =>
      sampleLine({ type: 'LineString', coordinates: [[0, 0]] }, 500),
    ).toThrow('at least two coordinates');
  });

  it('throws on zero-length line', () => {
    expect(() =>
      sampleLine({ type: 'LineString', coordinates: [[0, 0], [0, 0]] }, 500),
    ).toThrow('zero length');
  });

  it('cross-checks against the Python haversine for a known meridian arc', () => {
    // 1 degree of latitude at the equator along the prime meridian
    // Python: haversine_m(0, 0, 0, 1) = 2 * 6371008.8 * asin(sin(pi/360))
    const expectedM = 2 * EARTH_RADIUS_M * Math.asin(Math.sin(Math.PI / 360));
    const line: LineString = {
      type: 'LineString',
      coordinates: [[0, 0], [0, 1]],
    };
    const samples = sampleLine(line, expectedM);
    // Should produce exactly 2 samples: k=0 and k=1 (the endpoint)
    expect(samples.length).toBe(2);
    expect(samples[1].mile).toBeCloseTo(expectedM / METERS_PER_MILE, 4);
  });
});

describe('tileForPoint', () => {
  it('returns tile 0,0 at zoom 0 for any point', () => {
    expect(tileForPoint(0, 0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('computes known tile coordinates at zoom 12', () => {
    // Reno, NV approx 39.53N, 119.81W
    const { x, y } = tileForPoint(-119.81, 39.53, 12);
    expect(x).toBe(684);
    expect(y).toBe(1557);
  });
});

describe('lngLatToTileLocal', () => {
  it('returns the center of a tile as roughly extent/2 for a point at the tile center', () => {
    const z = 12;
    const extent = 4096;
    // Use the center of tile 680, 1582
    const n = 2 ** z;
    const centerLng = ((680 + 0.5) / n) * 360 - 180;
    const centerLatRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (1582 + 0.5)) / n)));
    const centerLat = (centerLatRad * 180) / Math.PI;

    const local = lngLatToTileLocal(centerLng, centerLat, z, 680, 1582, extent);
    expect(local.x).toBeCloseTo(extent / 2, 0);
    expect(local.y).toBeCloseTo(extent / 2, 0);
  });
});
