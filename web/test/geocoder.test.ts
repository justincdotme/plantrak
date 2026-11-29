import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  search,
  reverse,
  createDebouncedSearch,
  normalizeExtent,
} from '../src/routing/geocoder';

// Mock env so we don't hit a real server.
vi.mock('../src/config/env', () => ({
  env: {
    routerUrl: '',
    geocoderUrl: 'https://mock-geocoder.test',
    basemapStyle: '',
    pmtilesUrl: '',
    metaUrl: '',
    footprintUrl: '',
  },
}));

function photonFeature(props: Record<string, any>, coords: [number, number] = [-115.14, 36.17]) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: coords },
    properties: {
      osm_key: 'place',
      osm_value: 'city',
      osm_type: 'N',
      osm_id: 1,
      ...props,
    },
  };
}

function photonResponse(features: any[]) {
  return { type: 'FeatureCollection', features };
}

describe('normalizeExtent', () => {
  it('reorders Photon extent [west, north, east, south] to GeoJSON [west, south, east, north]', () => {
    const result = normalizeExtent([-115.3, 36.2, -115.1, 36.0]);
    expect(result).toEqual([-115.3, 36.0, -115.1, 36.2]);
  });
});

describe('label builder', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses name as primary when present', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify(photonResponse([photonFeature({ name: 'Bishop', state: 'California', country: 'United States' })])),
        { status: 200 },
      ),
    );

    const places = await search('Bishop', { lat: 37, lon: -118 });
    expect(places[0].primary).toBe('Bishop');
    expect(places[0].secondary).toBe('California, United States');
  });

  it('uses housenumber+street as primary when no name exists', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify(photonResponse([
          photonFeature({
            housenumber: '123',
            street: 'Main St',
            city: 'Tonopah',
            state: 'Nevada',
          }),
        ])),
        { status: 200 },
      ),
    );

    const places = await search('123 Main', { lat: 38, lon: -117 });
    expect(places[0].primary).toBe('123 Main St');
    expect(places[0].secondary).toBe('Tonopah, Nevada');
  });

  it('falls back to city/state/country when nothing else is available', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify(photonResponse([
          photonFeature({ country: 'United States' }),
        ])),
        { status: 200 },
      ),
    );

    const places = await search('somewhere', { lat: 38, lon: -117 });
    expect(places[0].primary).toBe('United States');
    expect(places[0].secondary).toBe('');
  });

  it('does not duplicate the primary value in secondary', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify(photonResponse([
          photonFeature({ name: 'Nevada', state: 'Nevada', country: 'United States' }),
        ])),
        { status: 200 },
      ),
    );

    const places = await search('Nevada', { lat: 39, lon: -117 });
    expect(places[0].primary).toBe('Nevada');
    expect(places[0].secondary).not.toContain('Nevada');
    expect(places[0].secondary).toBe('United States');
  });
});

describe('reverse', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns coordinate string when API returns no features', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(photonResponse([])), { status: 200 }),
    );

    const place = await reverse(36.17, -115.14);
    expect(place.primary).toBe('36.1700, -115.1400');
    expect(place.lat).toBe(36.17);
    expect(place.lon).toBe(-115.14);
  });
});

describe('createDebouncedSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('fires once for a burst of keystrokes and returns the last query result', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify(photonResponse([photonFeature({ name: 'Reno' })])),
        { status: 200 },
      ),
    );

    const debouncedSearch = createDebouncedSearch();
    const bias = { lat: 39, lon: -119 };

    // Rapid-fire three queries.
    debouncedSearch('Ren', bias);
    debouncedSearch('Reno', bias);
    const lastPromise = debouncedSearch('Reno NV', bias);

    // Before the debounce fires, nothing has been fetched.
    expect(fetchMock).not.toHaveBeenCalled();

    // Advance past the 300 ms debounce.
    await vi.advanceTimersByTimeAsync(300);
    const results = await lastPromise;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = fetchMock.mock.calls[0][0] as string;
    expect(calledUrl).toContain('q=Reno+NV');
    expect(results).toHaveLength(1);
  });

  it('returns empty array for queries shorter than 3 characters', async () => {
    const debouncedSearch = createDebouncedSearch();
    const result = await debouncedSearch('Re', { lat: 39, lon: -119 });
    expect(result).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('aborts the previous in-flight request when a new keystroke arrives', async () => {
    const fetchMock = vi.mocked(fetch);

    let firstCallAborted = false;
    fetchMock.mockImplementation((_url, init) => {
      const signal = (init as RequestInit | undefined)?.signal;
      if (signal) {
        signal.addEventListener('abort', () => {
          firstCallAborted = true;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify(photonResponse([])), { status: 200 }),
      );
    });

    const debouncedSearch = createDebouncedSearch();
    const bias = { lat: 39, lon: -119 };

    debouncedSearch('Bishop', bias);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second query should abort the first request's controller.
    debouncedSearch('Tonopah', bias);
    expect(firstCallAborted).toBe(true);
  });
});
