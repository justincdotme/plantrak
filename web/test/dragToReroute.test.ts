import { describe, expect, it } from 'vitest';

import { isReleaseInsideMap } from '../src/map/useDragToReroute';

const rect = { left: 100, top: 50, width: 800, height: 600 };

describe('isReleaseInsideMap', () => {
  it('accepts a release inside the map bounds', () => {
    expect(isReleaseInsideMap(500, 300, rect)).toBe(true);
  });

  it('rejects a release to the left of the map', () => {
    expect(isReleaseInsideMap(50, 300, rect)).toBe(false);
  });

  it('rejects a release above the map', () => {
    expect(isReleaseInsideMap(500, 20, rect)).toBe(false);
  });

  it('rejects a release to the right of the map', () => {
    expect(isReleaseInsideMap(950, 300, rect)).toBe(false);
  });

  it('rejects a release below the map', () => {
    expect(isReleaseInsideMap(500, 700, rect)).toBe(false);
  });

  it('accepts a release exactly on the edge', () => {
    expect(isReleaseInsideMap(100, 50, rect)).toBe(true);
    expect(isReleaseInsideMap(900, 650, rect)).toBe(true);
  });
});
