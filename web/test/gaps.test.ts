import { describe, expect, it } from 'vitest';

import { findGaps, gapsOverMiles, longestGap } from '../src/scoring/gaps';
import type { Sample, TierSeries } from '../src/scoring/types';

function halfMileSamples(count: number): Sample[] {
  return Array.from({ length: count }, (_, i) => ({ lon: 0, lat: 0, mile: i * 0.5 }));
}

describe('findGaps', () => {
  it('detects a gap that starts at the route start', () => {
    const gaps = findGaps([0, 0, 0, 3, 3] as TierSeries, halfMileSamples(5));
    // Gap ends where coverage resumes (sample 3 at mile 1.5), not at the last dead sample.
    expect(gaps.map((g) => [g.startMile, g.endMile])).toEqual([[0, 1.5]]);
  });

  it('closes a gap that runs to the end at the final sample', () => {
    const gaps = findGaps([3, 3, 0, 0, 0] as TierSeries, halfMileSamples(5));
    expect(gaps).toHaveLength(1);
    expect(gaps[0].endMile).toBe(2);
  });

  it('does not merge two gaps separated by one covered sample', () => {
    const gaps = findGaps([0, 0, 3, 0, 0] as TierSeries, halfMileSamples(5));
    expect(gaps).toHaveLength(2);
    expect(gaps.map((g) => g.sampleCount)).toEqual([2, 2]);
  });

  it('never reports an out-of-footprint stretch as a gap', () => {
    expect(findGaps([3, null, null, 3] as TierSeries, halfMileSamples(4))).toEqual([]);
  });

  it('lets an unknown sample terminate a gap rather than extend it', () => {
    const gaps = findGaps([0, 0, null, 0] as TierSeries, halfMileSamples(4));
    expect(gaps.map((g) => g.sampleCount)).toEqual([2, 1]);
  });

  it('honors a tier floor above zero', () => {
    const gaps = findGaps([3, 1, 1, 3] as TierSeries, halfMileSamples(4), 1);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].sampleCount).toBe(2);
  });

  it('gives a single-sample dead zone nonzero length equal to one interval', () => {
    const gaps = findGaps([3, 0, 3] as TierSeries, halfMileSamples(3));
    expect(gaps).toHaveLength(1);
    expect(gaps[0].sampleCount).toBe(1);
    expect(gaps[0].lengthMiles).toBe(0.5);
  });

  it('produces a two-point feature for a single-sample gap in the export filter', () => {
    // A single-sample gap at index 1 now spans samples[1].mile to samples[2].mile,
    // so filtering samples by [startMile, endMile] yields 2 points.
    const samples = halfMileSamples(5);
    const gaps = findGaps([3, 0, 3, 3, 3] as TierSeries, samples);
    expect(gaps).toHaveLength(1);
    const gap = gaps[0];
    const within = samples.filter((s) => s.mile >= gap.startMile && s.mile <= gap.endMile);
    expect(within.length).toBeGreaterThanOrEqual(2);
  });
});

describe('gap summaries', () => {
  it('picks the longest gap by distance, not by sample count', () => {
    const gaps = [
      { startMile: 0, endMile: 1, sampleCount: 9, lengthMiles: 1 },
      { startMile: 5, endMile: 9, sampleCount: 3, lengthMiles: 4 },
    ];
    expect(longestGap(gaps)?.startMile).toBe(5);
  });

  it('returns null when there are no gaps', () => {
    expect(longestGap([])).toBeNull();
  });

  it('counts only gaps strictly longer than the threshold', () => {
    const gaps = [
      { startMile: 0, endMile: 1, sampleCount: 3, lengthMiles: 1 },
      { startMile: 3, endMile: 5, sampleCount: 5, lengthMiles: 2 },
    ];
    expect(gapsOverMiles(gaps, 1)).toBe(1);
  });
});
