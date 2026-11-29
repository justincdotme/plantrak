import { describe, it, expect } from 'vitest';
import { buildRamp, oklchToOklab } from '../src/coverage/ramps.ts';

/** Euclidean distance in OKLab, the perceptual uniformity space. */
function oklabDistance(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

describe('buildRamp', () => {
  it('produces monotonically decreasing lightness from lowest to highest tier', () => {
    const ramp = buildRamp({ hue: 25, tiersPresent: [1, 3, 4, 5] });
    const tiers = [1, 3, 4, 5];
    const lightnesses = tiers.map((t) => ramp[t].lightness);
    for (let i = 1; i < lightnesses.length; i++) {
      expect(lightnesses[i]).toBeLessThan(lightnesses[i - 1]);
    }
  });

  it('excludes tier 0 from the ramp', () => {
    const ramp = buildRamp({ hue: 25, tiersPresent: [0, 1, 3, 4, 5] });
    expect(ramp[0]).toBeUndefined();
    expect(ramp[1]).toBeDefined();
  });

  it('includes only the tiers in tiersPresent, skipping absent tier 2', () => {
    const ramp = buildRamp({ hue: 25, tiersPresent: [1, 3, 4, 5] });
    const keys = Object.keys(ramp)
      .map(Number)
      .sort((a, b) => a - b);
    expect(keys).toEqual([1, 3, 4, 5]);
  });

  it('produces different colors for different hues at the same tier', () => {
    const rampA = buildRamp({ hue: 25, tiersPresent: [1, 3, 4, 5] });
    const rampB = buildRamp({ hue: 250, tiersPresent: [1, 3, 4, 5] });
    expect(rampA[3].rgba).not.toEqual(rampB[3].rgba);
  });

  it('emits valid CSS color strings', () => {
    const ramp = buildRamp({ hue: 340, tiersPresent: [1, 3, 4, 5] });
    for (const tier of [1, 3, 4, 5]) {
      expect(ramp[tier].css).toMatch(/^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/);
    }
  });

  it('keeps rgba values within the 0-255 range', () => {
    for (const hue of [25, 250, 340]) {
      const ramp = buildRamp({ hue, tiersPresent: [1, 3, 4, 5] });
      for (const tier of [1, 3, 4, 5]) {
        for (const channel of ramp[tier].rgba) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(255);
        }
      }
    }
  });

  it('handles a single tier', () => {
    const ramp = buildRamp({ hue: 25, tiersPresent: [5] });
    expect(Object.keys(ramp)).toEqual(['5']);
    expect(ramp[5].lightness).toBeCloseTo(0.78, 2);
  });

  /**
   * Adjacent tiers must be perceptually far enough apart that a user can tell
   * them apart on the map. The threshold is set well above the just-noticeable
   * difference (~0.02 in OKLab) and below the measured distance so the test
   * catches any narrowing of the ramp without being brittle.
   */
  it('maintains minimum perceptual distance between adjacent tiers for all provider hues', () => {
    const MIN_OKLAB_DISTANCE = 0.08;
    const tiers = [1, 3, 4, 5];

    for (const hue of [25, 250, 340]) {
      const ramp = buildRamp({ hue, tiersPresent: tiers });

      for (let i = 0; i < tiers.length - 1; i++) {
        const a = ramp[tiers[i]];
        const b = ramp[tiers[i + 1]];
        const labA = oklchToOklab(a.lightness, a.chroma, hue);
        const labB = oklchToOklab(b.lightness, b.chroma, hue);
        const dist = oklabDistance(labA, labB);

        expect(
          dist,
          `hue ${hue}, tier ${tiers[i]}->${tiers[i + 1]}: ${dist.toFixed(4)} < ${MIN_OKLAB_DISTANCE}`,
        ).toBeGreaterThanOrEqual(MIN_OKLAB_DISTANCE);
      }
    }
  });
});
