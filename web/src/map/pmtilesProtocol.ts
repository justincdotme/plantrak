import { addProtocol } from 'maplibre-gl';
import { Protocol } from 'pmtiles';

import { getArchive } from '../coverage/archive';

let registered = false;

/**
 * Browser-only. Kept out of coverage/archive.ts so the scorer, which runs under vitest in node,
 * never has to import maplibre.
 */
export function registerPmtilesProtocol(): void {
  if (registered) return;
  const protocol = new Protocol();
  addProtocol('pmtiles', protocol.tile);
  protocol.add(getArchive());
  registered = true;
}
