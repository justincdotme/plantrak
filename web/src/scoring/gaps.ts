import type { Gap, Sample, TierSeries } from './types';

/**
 * Runs of samples at or below maxTier. An unknown sample (no data loaded) ends a run without
 * starting one, so an out-of-footprint stretch is never reported as a coverage gap.
 *
 * A gap ends where coverage resumes (clamped at the route end for trailing gaps), not at
 * its own last dead sample. This keeps gap lengths consistent with the strip chart and
 * prevents single-sample dead zones from collapsing to zero length.
 */
export function findGaps(series: TierSeries, samples: Sample[], maxTier = 0): Gap[] {
  const gaps: Gap[] = [];
  let start: number | null = null;

  series.forEach((tier, i) => {
    const inGap = tier !== null && tier <= maxTier;
    if (inGap && start === null) start = i;
    else if (!inGap && start !== null) {
      const startMile = samples[start].mile;
      const endMile = samples[i].mile;
      gaps.push({
        startMile,
        endMile,
        sampleCount: i - start,
        lengthMiles: endMile - startMile,
      });
      start = null;
    }
  });
  if (start !== null) {
    const startMile = samples[start].mile;
    const endMile = samples[series.length - 1].mile;
    gaps.push({
      startMile,
      endMile,
      sampleCount: series.length - start,
      lengthMiles: endMile - startMile,
    });
  }

  return gaps;
}

export function longestGap(gaps: Gap[]): Gap | null {
  return gaps.reduce<Gap | null>(
    (best, gap) => (best === null || gap.lengthMiles > best.lengthMiles ? gap : best),
    null,
  );
}

export function gapsOverMiles(gaps: Gap[], miles = 1): number {
  return gaps.filter((g) => g.lengthMiles > miles).length;
}
