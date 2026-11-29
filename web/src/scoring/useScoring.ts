import { useEffect, useState } from 'react';

import type { LookupContext } from '../coverage/tileLookup';
import { reverse } from '../routing/geocoder';
import { selectedRoute, useStore } from '../state/store';
import { scoreRoute } from './score';
import type { Gap, ProviderScore, Sample } from './types';

function sampleNearest(samples: Sample[], mile: number): Sample | null {
  if (samples.length === 0) return null;
  let best = samples[0];
  for (const s of samples) {
    if (Math.abs(s.mile - mile) < Math.abs(best.mile - mile)) best = s;
  }
  return best;
}

/** Reverse-geocode endpoints of each provider's longest gap and return updated scores. */
async function enrichLongestGaps(
  scores: Record<string, ProviderScore>,
  samples: Sample[],
  signal: AbortSignal,
): Promise<Record<string, ProviderScore>> {
  const coordKey = (lat: number, lon: number) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const lookups = new Map<string, { lat: number; lon: number }>();
  const entries: { slug: string; startKey: string; endKey: string }[] = [];

  for (const [slug, score] of Object.entries(scores)) {
    const gap = score.longestGap;
    if (!gap) continue;
    const startSample = sampleNearest(samples, gap.startMile);
    const endSample = sampleNearest(samples, gap.endMile);
    if (!startSample || !endSample) continue;

    const sk = coordKey(startSample.lat, startSample.lon);
    const ek = coordKey(endSample.lat, endSample.lon);
    lookups.set(sk, { lat: startSample.lat, lon: startSample.lon });
    lookups.set(ek, { lat: endSample.lat, lon: endSample.lon });
    entries.push({ slug, startKey: sk, endKey: ek });
  }

  if (entries.length === 0) return scores;

  const results = new Map<string, string>();
  await Promise.all(
    [...lookups.entries()].map(async ([key, { lat, lon }]) => {
      try {
        const place = await reverse(lat, lon, signal);
        results.set(key, place.primary);
      } catch {
        // Failed lookups leave the field empty
      }
    }),
  );

  if (signal.aborted) return scores;

  const updated: Record<string, ProviderScore> = {};
  for (const [slug, score] of Object.entries(scores)) {
    const entry = entries.find((e) => e.slug === slug);
    if (!entry || !score.longestGap) {
      updated[slug] = score;
      continue;
    }
    const enrichedGap: Gap = {
      ...score.longestGap,
      startPlace: results.get(entry.startKey),
      endPlace: results.get(entry.endKey),
    };
    updated[slug] = {
      ...score,
      longestGap: enrichedGap,
      gaps: score.gaps.map((g) => (g === score.longestGap ? enrichedGap : g)),
    };
  }
  return updated;
}

/** Rescores whenever the selected route, environment, or provider selection changes. */
export function useScoring(context: LookupContext | null): Sample[] {
  const route = useStore(selectedRoute);
  const providersEnabled = useStore((s) => s.providersEnabled);
  const environment = useStore((s) => s.environment);
  const setScores = useStore((s) => s.setScores);
  const setScoreProgress = useStore((s) => s.setScoreProgress);
  const setScoreError = useStore((s) => s.setScoreError);
  const [samples, setSamples] = useState<Sample[]>([]);

  useEffect(() => {
    if (!context || !route || !providersEnabled.length) {
      setScores({});
      setSamples([]);
      setScoreProgress(null);
      return;
    }

    let live = true;
    const abort = new AbortController();
    setScoreProgress(0);
    setScoreError(null);
    scoreRoute({
      route: route.geometry,
      providers: providersEnabled,
      environment,
      context,
      signal: abort.signal,
      onProgress: (fraction) => {
        if (live) setScoreProgress(fraction);
      },
    })
      .then(async (outcome) => {
        if (!live) return;
        setSamples(outcome.samples);
        setScores(outcome.scores);
        setScoreProgress(null);

        try {
          const enriched = await enrichLongestGaps(outcome.scores, outcome.samples, abort.signal);
          if (live) setScores(enriched);
        } catch {
          // Place name enrichment is best-effort
        }
      })
      .catch((error: unknown) => {
        if (!live || abort.signal.aborted) return;
        setScores({});
        setSamples([]);
        setScoreProgress(null);
        setScoreError(error instanceof Error ? error.message : 'scoring failed');
      });

    return () => {
      live = false;
      abort.abort();
    };
  }, [context, route, providersEnabled, environment, setScores, setScoreProgress, setScoreError]);

  return samples;
}
