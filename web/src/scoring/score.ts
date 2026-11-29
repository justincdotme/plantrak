import type { LineString } from 'geojson';

import { getLookupContext, prefetchTilesFor, tierAtCached } from '../coverage/tileLookup';
import type { LookupContext } from '../coverage/tileLookup';
import type { Environment } from '../state/store';
import { findGaps, gapsOverMiles, longestGap } from './gaps';
import { sampleLine } from './sample';
import type { ProviderScore, Sample, TierSeries } from './types';

export const DEFAULT_INTERVAL_METERS = 500;

export interface ScoreRequest {
  route: LineString;
  providers: string[];
  environment: Environment;
  intervalMeters?: number;
  onProgress?: (fraction: number) => void;
  context?: LookupContext;
  signal?: AbortSignal;
}

export interface ScoreOutcome {
  samples: Sample[];
  scores: Record<string, ProviderScore>;
}

export function summarize(
  provider: string,
  series: TierSeries,
  samples: Sample[],
): ProviderScore {
  const tierCounts: Record<number, number> = {};
  let unknownCount = 0;
  for (const tier of series) {
    if (tier === null) unknownCount += 1;
    else tierCounts[tier] = (tierCounts[tier] ?? 0) + 1;
  }
  const gaps = findGaps(series, samples);
  return {
    provider,
    totalMiles: samples.length ? samples[samples.length - 1].mile : 0,
    sampleCount: series.length,
    unknownCount,
    tierCounts,
    series,
    gaps,
    longestGap: longestGap(gaps),
    gapsOverMile: gapsOverMiles(gaps),
  };
}

export async function scoreRoute({
  route,
  providers,
  environment,
  intervalMeters = DEFAULT_INTERVAL_METERS,
  onProgress,
  context,
  signal,
}: ScoreRequest): Promise<ScoreOutcome> {
  const samples = sampleLine(route, intervalMeters);
  const ctx = context ?? (await getLookupContext());

  // Tile fetching dominates the wall clock, so it owns most of the progress bar.
  await prefetchTilesFor(
    samples,
    ctx,
    (done, total) => onProgress?.(total ? (0.85 * done) / total : 0.85),
    signal,
  );

  const scores: Record<string, ProviderScore> = {};
  providers.forEach((provider, index) => {
    const series: TierSeries = samples.map((s) =>
      tierAtCached(s.lon, s.lat, provider, environment, ctx),
    );
    scores[provider] = summarize(provider, series, samples);
    onProgress?.(0.85 + (0.15 * (index + 1)) / providers.length);
  });

  onProgress?.(1);
  return { samples, scores };
}
