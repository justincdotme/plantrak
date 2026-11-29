import { MaskExtension } from '@deck.gl/extensions';
import { GeoJsonLayer } from '@deck.gl/layers';
import type { Layer } from '@deck.gl/core';
import type { Feature, MultiPolygon, Polygon } from 'geojson';

import { getArchive } from '../coverage/archive';
import { PMTILES_DUMMY_URL, PMTilesMVTLayer } from '../coverage/PMTilesMVTLayer';
import type { ProviderRamps } from '../coverage/rampCache';
import type { CoverageMeta } from '../coverage/meta';
import type { Environment } from '../state/store';

export const TRANSPARENT: [number, number, number, number] = [0, 0, 0, 0];
const MASK_ID = 'corridor-mask';
const MAX_BUFFER_VERTICES = 500;

/** Reduce a coordinate array to at most `maxVertices` by uniform sampling. */
export function downsampleCoords(
  coords: number[][],
  maxVertices: number = MAX_BUFFER_VERTICES,
): number[][] {
  if (coords.length <= maxVertices) return coords;
  const step = (coords.length - 1) / (maxVertices - 1);
  const result: number[][] = [];
  for (let i = 0; i < maxVertices - 1; i++) {
    result.push(coords[Math.round(i * step)]);
  }
  result.push(coords[coords.length - 1]);
  return result;
}

export interface CoverageLayerOptions {
  meta: CoverageMeta;
  ramps: ProviderRamps;
  providersEnabled: string[];
  environment: Environment;
  tierFloor: number;
  corridorMask: Feature<Polygon | MultiPolygon> | null;
  beforeId?: string;
}

/** Overlapping color families turn to mud at full opacity once more than one provider is on. */
function fillAlpha(enabledCount: number): number {
  return enabledCount > 1 ? 140 : 205;
}

export function coverageFillColor(
  properties: Record<string, unknown>,
  enabled: ReadonlySet<string>,
  environment: string,
  tierFloor: number,
  ramps: ProviderRamps,
  alpha: number,
): readonly [number, number, number, number] {
  const slug = properties.provider as string;
  if (!enabled.has(slug)) return TRANSPARENT;
  if (properties.env !== environment) return TRANSPARENT;
  const tier = Number(properties.tier);
  if (tier < tierFloor) return TRANSPARENT;
  const color = ramps[slug]?.[tier];
  return color ? ([color.rgba[0], color.rgba[1], color.rgba[2], alpha] as const) : TRANSPARENT;
}

export function buildCoverageLayers({
  meta,
  ramps,
  providersEnabled,
  environment,
  tierFloor,
  corridorMask,
  beforeId,
}: CoverageLayerOptions): Layer[] {
  const ordered = meta.providers.filter((p) => providersEnabled.includes(p.slug));
  if (!ordered.length) return [];

  const layers: Layer[] = [];
  const alpha = fillAlpha(ordered.length);
  const masked = corridorMask !== null;

  if (masked) {
    layers.push(
      new GeoJsonLayer({
        id: MASK_ID,
        data: corridorMask,
        operation: 'mask',
        beforeId,
      }),
    );
  }

  const enabled = new Set(ordered.map((p) => p.slug));
  const enabledKey = [...enabled].sort().join(',');

  layers.push(
    new PMTilesMVTLayer({
      id: 'coverage',
      archive: getArchive(),
      data: PMTILES_DUMMY_URL,
      beforeId,
      minZoom: meta.minZoom,
      maxZoom: meta.maxZoom,
      binary: true,
      pickable: false,
      stroked: false,
      filled: true,
      // Interleaved mode turns on depth writes, which makes coplanar fills at z=0 z-fight.
      parameters: { depthCompare: 'always', depthWriteEnabled: false },
      getFillColor: (f: { properties: Record<string, unknown> }) =>
        coverageFillColor(f.properties, enabled, environment, tierFloor, ramps, alpha),
      updateTriggers: { getFillColor: [enabledKey, environment, tierFloor, alpha] },
      extensions: masked ? [new MaskExtension()] : [],
      maskId: masked ? MASK_ID : undefined,
    }),
  );

  return layers;
}
