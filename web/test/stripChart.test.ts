import { describe, expect, it } from 'vitest';

import { collapseRuns } from '../src/ui/StripChart';
import type { Sample } from '../src/scoring/types';

function halfMileSamples(count: number): Sample[] {
  return Array.from({ length: count }, (_, i) => ({ lon: 0, lat: 0, mile: i * 0.5 }));
}

describe('collapseRuns', () => {
  it('gives a one-sample dead zone real width so it stays visible', () => {
    const runs = collapseRuns([3, 3, 0, 3, 3], halfMileSamples(5));
    const dead = runs.find((r) => r.tier === 0)!;
    expect(dead.endMile - dead.startMile).toBeGreaterThan(0);
    expect(dead.startMile).toBe(1);
    expect(dead.endMile).toBe(1.5);
  });

  it('tiles the axis with no gaps between runs', () => {
    const runs = collapseRuns([5, 5, 3, 0, 1], halfMileSamples(5));
    for (let i = 1; i < runs.length; i++) {
      expect(runs[i].startMile).toBe(runs[i - 1].endMile);
    }
    expect(runs[0].startMile).toBe(0);
    expect(runs[runs.length - 1].endMile).toBe(2);
  });

  it('merges contiguous equal tiers into one run', () => {
    expect(collapseRuns([3, 3, 3, 3], halfMileSamples(4))).toHaveLength(1);
  });

  it('keeps unknown stretches separate from tier zero', () => {
    const runs = collapseRuns([0, null, 0], halfMileSamples(3));
    expect(runs.map((r) => r.tier)).toEqual([0, null, 0]);
  });

  it('returns nothing for an empty series', () => {
    expect(collapseRuns([], [])).toEqual([]);
  });
});
