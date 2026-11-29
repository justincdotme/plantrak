import { describe, expect, it } from 'vitest';

import { findGaps, gapsOverMiles, longestGap } from '../src/scoring/gaps';
import { milesAtLeast, pctAt, pctAtLeast, rank } from '../src/scoring/objectives';
import type { ProviderScore, Sample, TierSeries } from '../src/scoring/types';

function score(provider: string, series: TierSeries): ProviderScore {
  const samples: Sample[] = series.map((_, i) => ({ lon: 0, lat: 0, mile: i * 0.5 }));
  const tierCounts: Record<number, number> = {};
  let unknownCount = 0;
  for (const tier of series) {
    if (tier === null) unknownCount += 1;
    else tierCounts[tier] = (tierCounts[tier] ?? 0) + 1;
  }
  const gaps = findGaps(series, samples);
  return {
    provider,
    totalMiles: samples[samples.length - 1].mile,
    sampleCount: series.length,
    unknownCount,
    tierCounts,
    series,
    gaps,
    longestGap: longestGap(gaps),
    gapsOverMile: gapsOverMiles(gaps),
  };
}

describe('rank', () => {
  const scores = {
    alpha: score('alpha', [3, 3, 3, 3]),
    beta: score('beta', [5, 5, 0, 0]),
    gamma: score('gamma', [1, 1, 1, 1]),
  };

  it('picks the provider with the fewest dead miles by default', () => {
    expect(rank(scores, 'min_no_coverage')[0]).toBe('alpha');
  });

  it('picks the provider with the most 5G when asked', () => {
    expect(rank(scores, 'max_5g')[0]).toBe('beta');
  });

  it('picks the provider with the most voice coverage when asked', () => {
    expect(rank(scores, 'max_voice')[0]).toBe('alpha');
  });

  it('breaks a dead-mile tie on voice-only miles, then on data miles', () => {
    const tied = { alpha: score('alpha', [1, 1, 3, 3]), beta: score('beta', [3, 3, 3, 3]) };
    expect(rank(tied, 'min_no_coverage')).toEqual(['beta', 'alpha']);
  });

  it('rejects an unknown objective', () => {
    expect(() => rank({}, 'maximize_vibes' as never)).toThrow(/unknown objective/);
  });
});

describe('percentages', () => {
  it('accounts for the whole route including unknown stretches', () => {
    const s = score('vzw', [5, 3, 0, null, 1]);
    const known = [5, 3, 1, 0].reduce((sum, t) => sum + pctAt(s, t), 0);
    const unknown = (100 * s.unknownCount) / s.sampleCount;
    expect(known + unknown).toBeCloseTo(100, 9);
    expect(pctAtLeast(s, 2)).toBeCloseTo(40, 9);
    expect(pctAtLeast(s, 1)).toBeCloseTo(60, 9);
  });

  it('measures miles at or above a tier, not just at it', () => {
    const s = score('vzw', [5, 4, 3, 1]);
    expect(milesAtLeast(s, 3)).toBeCloseTo((1.5 * 3) / 4, 9);
  });
});
