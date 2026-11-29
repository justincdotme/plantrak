import { describe, expect, it } from 'vitest';

import { decodeHash, encodeHash } from '../src/state/urlHash';
import type { HashState } from '../src/state/urlHash';

const STATE: HashState = {
  waypoints: [
    { id: 'a', lat: 36.1699, lon: -115.1398, label: 'Las Vegas, NV', role: 'start' },
    { id: 'b', lat: 38.0672, lon: -117.2298, label: 'Tonopah & Main', role: 'via' },
    { id: 'c', lat: 39.5296, lon: -119.8138, label: 'Reno, NV', role: 'end' },
  ],
  selectedRouteIndex: 2,
  providersEnabled: ['vzw', 'att'],
  environment: 'outdoor',
  corridorOn: true,
  corridorKm: 8,
  tierFloor: 3,
  objective: 'max_5g',
};

describe('url hash', () => {
  it('round-trips labels containing commas and ampersands', () => {
    const decoded = decodeHash(encodeHash(STATE));
    expect(decoded?.waypoints?.map((w) => w.label)).toEqual([
      'Las Vegas, NV',
      'Tonopah & Main',
      'Reno, NV',
    ]);
  });

  it('round-trips every non-waypoint setting', () => {
    const decoded = decodeHash(encodeHash(STATE));
    expect(decoded).toMatchObject({
      selectedRouteIndex: 2,
      providersEnabled: ['vzw', 'att'],
      environment: 'outdoor',
      corridorOn: true,
      corridorKm: 8,
      tierFloor: 3,
      objective: 'max_5g',
    });
  });

  it('preserves waypoint order and roles', () => {
    const decoded = decodeHash(encodeHash(STATE));
    expect(decoded?.waypoints?.map((w) => w.role)).toEqual(['start', 'via', 'end']);
    expect(decoded?.waypoints?.map((w) => [w.lat, w.lon])).toEqual([
      [36.1699, -115.1398],
      [38.0672, -117.2298],
      [39.5296, -119.8138],
    ]);
  });

  it('encodes a disabled corridor distinctly from a zero width', () => {
    const off = decodeHash(encodeHash({ ...STATE, corridorOn: false }));
    expect(off?.corridorOn).toBe(false);
    expect(off?.corridorKm).toBeUndefined();
  });

  it('round-trips an empty provider list', () => {
    const none = decodeHash(encodeHash({ ...STATE, providersEnabled: [] }));
    expect(none?.providersEnabled).toEqual([]);
  });

  it('ignores values it does not recognize instead of throwing', () => {
    const decoded = decodeHash('#env=underwater&floor=abc&obj=vibes&alt=-3');
    expect(decoded?.environment).toBeUndefined();
    expect(decoded?.tierFloor).toBeUndefined();
    expect(decoded?.objective).toBeUndefined();
    expect(decoded?.selectedRouteIndex).toBeUndefined();
  });

  it('returns null for an empty hash', () => {
    expect(decodeHash('')).toBeNull();
    expect(decodeHash('#')).toBeNull();
  });

  it('handles a two-waypoint route with no vias', () => {
    const two = { ...STATE, waypoints: [STATE.waypoints[0], STATE.waypoints[2]] };
    const decoded = decodeHash(encodeHash(two));
    expect(decoded?.waypoints?.map((w) => w.role)).toEqual(['start', 'end']);
  });
});
