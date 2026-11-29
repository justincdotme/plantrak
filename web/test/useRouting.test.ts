import { describe, it, expect } from 'vitest';

import { waypointRouteKey } from '../src/routing/useRouting';

describe('waypointRouteKey', () => {
  it('produces the same key regardless of label differences', () => {
    const before = [
      { lat: 36.17, lon: -115.14, label: 'Via point' },
      { lat: 39.53, lon: -119.81, label: 'Via point' },
    ];
    const after = [
      { lat: 36.17, lon: -115.14, label: 'Las Vegas, NV' },
      { lat: 39.53, lon: -119.81, label: 'Reno, NV' },
    ];
    expect(waypointRouteKey(before)).toBe(waypointRouteKey(after));
  });

  it('changes when a coordinate changes', () => {
    const original = [
      { lat: 36.17, lon: -115.14 },
      { lat: 39.53, lon: -119.81 },
    ];
    const moved = [
      { lat: 36.17, lon: -115.14 },
      { lat: 40.0, lon: -119.81 },
    ];
    expect(waypointRouteKey(original)).not.toBe(waypointRouteKey(moved));
  });

  it('changes when waypoint order changes', () => {
    const forward = [
      { lat: 36.17, lon: -115.14 },
      { lat: 39.53, lon: -119.81 },
    ];
    const reversed = [
      { lat: 39.53, lon: -119.81 },
      { lat: 36.17, lon: -115.14 },
    ];
    expect(waypointRouteKey(forward)).not.toBe(waypointRouteKey(reversed));
  });

  it('changes when a waypoint is added', () => {
    const two = [
      { lat: 36.17, lon: -115.14 },
      { lat: 39.53, lon: -119.81 },
    ];
    const three = [
      { lat: 36.17, lon: -115.14 },
      { lat: 38.0, lon: -117.5 },
      { lat: 39.53, lon: -119.81 },
    ];
    expect(waypointRouteKey(two)).not.toBe(waypointRouteKey(three));
  });

  it('returns empty string for empty waypoints', () => {
    expect(waypointRouteKey([])).toBe('');
  });
});
