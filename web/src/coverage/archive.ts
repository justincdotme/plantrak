import { PMTiles } from 'pmtiles';

import { env } from '../config/env';

let archive = new PMTiles(env.pmtilesUrl);

/** The one archive instance shared by the map and the scorer, so they share its directory cache. */
export function getArchive(): PMTiles {
  return archive;
}

export function setArchive(replacement: PMTiles): void {
  archive = replacement;
}

export interface ArchiveHeader {
  minZoom: number;
  maxZoom: number;
  extent: [number, number, number, number];
}

export async function getArchiveHeader(): Promise<ArchiveHeader> {
  const header = await archive.getHeader();
  return {
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    extent: [header.minLon, header.minLat, header.maxLon, header.maxLat],
  };
}
