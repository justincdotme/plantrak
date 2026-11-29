import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { OsrmProvider, supportsAlternatives } from '../src/routing/osrm';
import { RoutingError } from '../src/routing/types';
import type { Waypoint } from '../src/routing/types';

// Mock env so we don't hit a real server.
vi.mock('../src/config/env', () => ({
  env: {
    routerUrl: 'https://mock-router.test',
    geocoderUrl: '',
    basemapStyle: '',
    pmtilesUrl: '',
    metaUrl: '',
    footprintUrl: '',
  },
}));

function makeWaypoint(lat: number, lon: number, role: 'start' | 'via' | 'end' = 'via'): Waypoint {
  return { id: `wp-${lat}-${lon}`, lat, lon, label: `${lat},${lon}`, role };
}

function okResponse(routes: any[] = []) {
  return {
    code: 'Ok',
    routes,
    waypoints: [],
  };
}

function singleRoute(distance = 50000, duration = 3600) {
  return {
    distance,
    duration,
    geometry: { type: 'LineString', coordinates: [[-115.1, 36.1], [-119.8, 39.5]] },
    legs: [{ distance, duration }],
  };
}

describe('supportsAlternatives', () => {
  it('returns true for exactly two waypoints', () => {
    expect(supportsAlternatives([makeWaypoint(36, -115), makeWaypoint(39, -119)])).toBe(true);
  });

  it('returns false for three or more waypoints', () => {
    const wps = [makeWaypoint(36, -115), makeWaypoint(38, -117), makeWaypoint(39, -119)];
    expect(supportsAlternatives(wps)).toBe(false);
  });

  it('returns false for fewer than two waypoints', () => {
    expect(supportsAlternatives([makeWaypoint(36, -115)])).toBe(false);
  });
});

describe('OsrmProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('serializes coordinates as lon,lat in waypoint order', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(okResponse([singleRoute()])), { status: 200 }),
    );

    const provider = new OsrmProvider(0);
    const start = makeWaypoint(36.17, -115.14, 'start');
    const end = makeWaypoint(39.53, -119.81, 'end');

    await provider.route([start, end], { alternatives: false });

    const calledUrl = fetchMock.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/route/v1/driving/-115.14,36.17;-119.81,39.53');
  });

  it('requests alternatives=true only when there are exactly two waypoints', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(okResponse([singleRoute()])), { status: 200 })),
    );

    const provider = new OsrmProvider(0);
    const start = makeWaypoint(36, -115, 'start');
    const mid = makeWaypoint(38, -117, 'via');
    const end = makeWaypoint(39, -119, 'end');

    // Two waypoints: alternatives=true should be in URL
    await provider.route([start, end], { alternatives: true });
    const twoWpUrl = fetchMock.mock.calls[0][0] as string;
    expect(twoWpUrl).toContain('alternatives=true');

    fetchMock.mockClear();

    // Three waypoints: alternatives=false regardless of the flag
    await provider.route([start, mid, end], { alternatives: true });
    const threeWpUrl = fetchMock.mock.calls[0][0] as string;
    expect(threeWpUrl).toContain('alternatives=false');
  });

  it('throws RoutingError for non-Ok code values', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'NoRoute' }), { status: 200 }),
    );

    const provider = new OsrmProvider(0);
    await expect(
      provider.route(
        [makeWaypoint(36, -115, 'start'), makeWaypoint(39, -119, 'end')],
        { alternatives: false },
      ),
    ).rejects.toThrow(RoutingError);
  });

  it('maps known error codes to human-readable messages', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'NoSegment' }), { status: 200 }),
    );

    const provider = new OsrmProvider(0);
    try {
      await provider.route(
        [makeWaypoint(36, -115, 'start'), makeWaypoint(39, -119, 'end')],
        { alternatives: false },
      );
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(RoutingError);
      expect((err as RoutingError).message).toContain('could not be matched');
    }
  });

  it('passes through distance and duration in meters and seconds without conversion', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify(okResponse([singleRoute(123456.7, 4321.5)])),
        { status: 200 },
      ),
    );

    const provider = new OsrmProvider(0);
    const results = await provider.route(
      [makeWaypoint(36, -115, 'start'), makeWaypoint(39, -119, 'end')],
      { alternatives: false },
    );

    expect(results[0].distanceMeters).toBe(123456.7);
    expect(results[0].durationSeconds).toBe(4321.5);
    expect(results[0].legs[0].distanceMeters).toBe(123456.7);
    expect(results[0].legs[0].durationSeconds).toBe(4321.5);
  });

  it('throttles two sequential requests to at least the configured interval', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(okResponse([singleRoute()])), { status: 200 })),
    );

    const provider = new OsrmProvider(1000);
    const start = makeWaypoint(36, -115, 'start');
    const end = makeWaypoint(39, -119, 'end');

    const p1 = provider.route([start, end], { alternatives: false });

    // First call fires immediately.
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const p2 = provider.route([start, end], { alternatives: false });

    // Second call should not have fired yet.
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // After the full 1000 ms interval from the first call, second fires.
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await Promise.all([p1, p2]);
  });
});

describe('throttle queue depth', () => {
  it('eventually runs every queued request, not just the first two', async () => {
    vi.useFakeTimers();
    try {
      const seen: string[] = [];
      const fetchMock = vi.fn(async (url: string) => {
        seen.push(url);
        return new Response(JSON.stringify(okResponse([singleRoute()])), { status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const provider = new OsrmProvider();
      const pending = ['a', 'b', 'c'].map((_, i) =>
        provider.route(
          [
            { id: `s${i}`, lat: 36, lon: -115, label: 's', role: 'start' },
            { id: `e${i}`, lat: 39, lon: -119, label: 'e', role: 'end' },
          ],
          { alternatives: false },
        ),
      );

      await vi.advanceTimersByTimeAsync(5000);
      await expect(Promise.all(pending)).resolves.toHaveLength(3);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
