import type { Feature, FeatureCollection, LineString } from 'geojson';

import type { CoverageMeta } from '../coverage/meta';
import type { RouteResult, Waypoint } from '../routing/types';
import { milesAt, pctAt, pctAtLeast } from './objectives';
import type { ProviderScore, Sample } from './types';

const CSV_TIERS = [5, 4, 3, 2, 1, 0];

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function scorecardCsv(
  scores: Record<string, ProviderScore>,
  meta: CoverageMeta,
): string {
  const header = [
    'provider',
    'tier',
    'tier_label',
    'percent_of_route',
    'miles',
    'route_miles',
    'percent_any_data',
    'percent_any_voice',
    'longest_gap_miles',
    'longest_gap_start_mile',
    'longest_gap_end_mile',
    'gaps_over_1_mile',
    'unknown_percent',
  ];
  const rows = [header.join(',')];

  for (const [slug, score] of Object.entries(scores)) {
    const gap = score.longestGap;
    const unknownPct = score.sampleCount
      ? (100 * score.unknownCount) / score.sampleCount
      : 0;
    for (const tier of CSV_TIERS) {
      rows.push(
        [
          slug,
          tier,
          meta.tiers[String(tier)] ?? '',
          pctAt(score, tier).toFixed(2),
          milesAt(score, tier).toFixed(2),
          score.totalMiles.toFixed(2),
          pctAtLeast(score, 2).toFixed(2),
          pctAtLeast(score, 1).toFixed(2),
          gap ? gap.lengthMiles.toFixed(2) : '',
          gap ? gap.startMile.toFixed(2) : '',
          gap ? gap.endMile.toFixed(2) : '',
          score.gapsOverMile,
          unknownPct.toFixed(2),
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return rows.join('\n') + '\n';
}

export function gapsGeoJson(
  scores: Record<string, ProviderScore>,
  samples: Sample[],
): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];
  for (const [slug, score] of Object.entries(scores)) {
    for (const gap of score.gaps) {
      const within = samples.filter((s) => s.mile >= gap.startMile && s.mile <= gap.endMile);
      if (within.length < 2) continue;
      features.push({
        type: 'Feature',
        properties: {
          provider: slug,
          startMile: Number(gap.startMile.toFixed(3)),
          endMile: Number(gap.endMile.toFixed(3)),
          lengthMiles: Number(gap.lengthMiles.toFixed(3)),
          startPlace: gap.startPlace ?? null,
          endPlace: gap.endPlace ?? null,
        },
        geometry: { type: 'LineString', coordinates: within.map((s) => [s.lon, s.lat]) },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export function routeGeoJson(route: RouteResult, waypoints: Waypoint[]): Feature<LineString> {
  return {
    type: 'Feature',
    properties: {
      distanceMeters: route.distanceMeters,
      durationSeconds: route.durationSeconds,
      waypoints: waypoints.map((w) => ({ lat: w.lat, lon: w.lon, label: w.label, role: w.role })),
    },
    geometry: route.geometry,
  };
}

export function downloadText(filename: string, mimeType: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
