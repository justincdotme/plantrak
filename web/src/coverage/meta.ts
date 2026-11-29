import type { Geometry } from 'geojson';

import { env } from '../config/env';

export interface ProviderMeta {
  slug: string;
  displayName: string;
  providerId: number;
  hue: number;
  tiersPresent: number[];
}

export interface MvnoMeta {
  slug: string;
  displayName: string;
  host: string;
}

export interface CoverageMeta {
  asOf: string;
  asOfLabel: string;
  vintageCode: string;
  published: string;
  providers: ProviderMeta[];
  mvnos?: MvnoMeta[];
  states: string[];
  tiers: Record<string, string>;
  tiersUnavailable: number[];
  environments: string[];
  analysisZoom: number;
  minZoom: number;
  maxZoom: number;
  layerName: string;
  archiveBytes: number;
}

export interface CoverageData {
  meta: CoverageMeta;
  footprint: Geometry;
}

export class PipelineNotRunError extends Error {
  constructor(detail: string) {
    super(
      `Pipeline has not run yet: ${detail}. ` +
        'Run the pipeline first (see README) to generate coverage data.',
    );
    this.name = 'PipelineNotRunError';
  }
}

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new PipelineNotRunError(`${label} returned ${response.status}`);
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) {
    throw new PipelineNotRunError(`${label} is missing (got ${contentType})`);
  }
  return response.json() as Promise<T>;
}

let cached: Promise<CoverageData> | null = null;

export function loadCoverageData(): Promise<CoverageData> {
  if (cached) return cached;
  cached = (async () => {
    const [meta, footprintFeature] = await Promise.all([
      fetchJson<CoverageMeta>(env.metaUrl, 'coverage.meta.json'),
      fetchJson<{ geometry: Geometry }>(env.footprintUrl, 'footprint.geojson'),
    ]);
    return { meta, footprint: footprintFeature.geometry };
  })();
  return cached;
}

/** Test seam so vitest can supply fixture metadata without an HTTP server. */
export function primeCoverageData(data: CoverageData): void {
  cached = Promise.resolve(data);
}

export function resetCoverageData(): void {
  cached = null;
}
