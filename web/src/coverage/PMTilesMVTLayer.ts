import { MVTLayer } from '@deck.gl/geo-layers';
import { parse } from '@loaders.gl/core';
import { MVTWorkerLoader } from '@loaders.gl/mvt';
import type { PMTiles } from 'pmtiles';
import { getArchive, type ArchiveHeader, getArchiveHeader } from './archive.ts';

/** beforeId comes from @deck.gl/maplibre and maskId from MaskExtension; neither is in MVTLayer's
 * own prop type, so they are declared here. */
type ExtraProps = { archive: PMTiles; beforeId?: string; maskId?: string };

export class PMTilesMVTLayer extends MVTLayer<any, ExtraProps> {
  static layerName = 'PMTilesMVTLayer';
  static defaultProps = {
    ...MVTLayer.defaultProps,
    archive: { type: 'object' as const, value: null as PMTiles | null },
  };

  async getTileData(loadProps: any) {
    const {
      index: { x, y, z },
      signal,
    } = loadProps;
    const range = await this.props.archive.getZxy(z, x, y, signal);
    if (!range || signal?.aborted) return null;
    return parse(range.data, MVTWorkerLoader, {
      ...this.getLoadOptions(),
      mvt: {
        shape: (this.state as any).binary ? 'binary' : 'geojson',
        coordinates: 'local',
        tileIndex: { x, y, z },
        layerProperty: 'layerName',
      },
    });
  }
}

/** Dummy URL that satisfies deck.gl's tile URL regex */
export const PMTILES_DUMMY_URL = 'pmtiles://local/{z}/{x}/{y}';

export async function getLayerBounds(
  archiveOverride?: PMTiles,
): Promise<ArchiveHeader> {
  if (archiveOverride) {
    const h = await archiveOverride.getHeader();
    return {
      minZoom: h.minZoom,
      maxZoom: h.maxZoom,
      extent: [h.minLon, h.minLat, h.maxLon, h.maxLat],
    };
  }
  return getArchiveHeader();
}

/** Re-exported so callers only need this module for layer construction. */
export { getArchive };
