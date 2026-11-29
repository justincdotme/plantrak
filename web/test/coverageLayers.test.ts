import { describe, expect, it } from 'vitest';

import {
  coverageFillColor,
  downsampleCoords,
  TRANSPARENT,
} from '../src/map/coverageLayers';
import type { ProviderRamps } from '../src/coverage/rampCache';
import type { TierColor } from '../src/coverage/ramps';

function color(r: number, g: number, b: number): TierColor {
  return { css: '', rgba: [r, g, b, 255], lightness: 0.5, chroma: 0.1 };
}

const ramps: ProviderRamps = {
  vzw: { 3: color(200, 50, 50), 5: color(100, 20, 20) },
  att: { 3: color(80, 120, 200), 5: color(40, 60, 100) },
};

describe('coverageFillColor', () => {
  it('returns transparent for a feature whose provider is not in the enabled set', () => {
    const props = { provider: 'att', env: 'vehicle', tier: 3 };
    const enabled = new Set(['vzw']);
    expect(coverageFillColor(props, enabled, 'vehicle', 0, ramps, 200)).toEqual(TRANSPARENT);
  });

  it('returns transparent when env does not match', () => {
    const props = { provider: 'vzw', env: 'outdoor', tier: 3 };
    const enabled = new Set(['vzw']);
    expect(coverageFillColor(props, enabled, 'vehicle', 0, ramps, 200)).toEqual(TRANSPARENT);
  });

  it('returns transparent when tier is below the floor', () => {
    const props = { provider: 'vzw', env: 'vehicle', tier: 3 };
    const enabled = new Set(['vzw']);
    expect(coverageFillColor(props, enabled, 'vehicle', 4, ramps, 200)).toEqual(TRANSPARENT);
  });

  it('returns transparent when the tier has no ramp entry', () => {
    const props = { provider: 'vzw', env: 'vehicle', tier: 1 };
    const enabled = new Set(['vzw']);
    expect(coverageFillColor(props, enabled, 'vehicle', 0, ramps, 200)).toEqual(TRANSPARENT);
  });

  it('returns the ramp color with supplied alpha when everything matches', () => {
    const props = { provider: 'vzw', env: 'vehicle', tier: 3 };
    const enabled = new Set(['vzw', 'att']);
    expect(coverageFillColor(props, enabled, 'vehicle', 0, ramps, 140)).toEqual([200, 50, 50, 140]);
  });

  it('gives different providers their own ramp colors from the same call', () => {
    const enabled = new Set(['vzw', 'att']);
    const vzwProps = { provider: 'vzw', env: 'vehicle', tier: 5 };
    const attProps = { provider: 'att', env: 'vehicle', tier: 5 };

    const vzwColor = coverageFillColor(vzwProps, enabled, 'vehicle', 0, ramps, 200);
    const attColor = coverageFillColor(attProps, enabled, 'vehicle', 0, ramps, 200);

    expect(vzwColor).toEqual([100, 20, 20, 200]);
    expect(attColor).toEqual([40, 60, 100, 200]);
    expect(vzwColor).not.toEqual(attColor);
  });
});

describe('downsampleCoords', () => {
  it('returns the input unchanged when below the vertex limit', () => {
    const coords = [[0, 0], [1, 1], [2, 2]];
    expect(downsampleCoords(coords, 10)).toBe(coords);
  });

  it('reduces a large array to the requested vertex count', () => {
    const coords = Array.from({ length: 1000 }, (_, i) => [i, i]);
    const result = downsampleCoords(coords, 100);
    expect(result).toHaveLength(100);
  });

  it('preserves the first and last coordinates', () => {
    const coords = Array.from({ length: 500 }, (_, i) => [i, i * 2]);
    const result = downsampleCoords(coords, 50);
    expect(result[0]).toEqual([0, 0]);
    expect(result[result.length - 1]).toEqual([499, 998]);
  });
});
