import { useEffect, useRef, useState } from 'react';

import type { CoverageMeta } from '../coverage/meta';
import { tierAt } from '../coverage/tileLookup';
import type { LookupContext } from '../coverage/tileLookup';
import { tileForPoint } from '../scoring/sample';
import type { Environment } from '../state/store';

export interface HoverPoint {
  lon: number;
  lat: number;
  x: number;
  y: number;
}

interface Props {
  point: HoverPoint | null;
  meta: CoverageMeta;
  context: LookupContext;
  providersEnabled: string[];
  environment: Environment;
}

type Reading = { slug: string; displayName: string; tier: number | null };

export function HoverTooltip({ point, meta, context, providersEnabled, environment }: Props) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const lastTileKey = useRef('');

  useEffect(() => {
    if (!point || !providersEnabled.length) {
      setReadings([]);
      lastTileKey.current = '';
      return;
    }

    const { x, y } = tileForPoint(point.lon, point.lat, context.zoom);
    const tileKey = `${x}/${y}`;
    if (tileKey === lastTileKey.current) return;

    let live = true;
    const rafId = requestAnimationFrame(() => {
      if (!live) return;
      lastTileKey.current = tileKey;
      const wanted = meta.providers.filter((p) => providersEnabled.includes(p.slug));
      Promise.all(
        wanted.map(async (provider) => ({
          slug: provider.slug,
          displayName: provider.displayName,
          tier: await tierAt(point.lon, point.lat, provider.slug, environment, context),
        })),
      ).then((result) => {
        if (live) setReadings(result);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(rafId);
    };
  }, [point, meta, context, providersEnabled, environment]);

  if (!point || !readings.length) return null;

  return (
    <div className="hover-tooltip" style={{ left: point.x + 14, top: point.y + 14 }}>
      {readings.map((reading) => (
        <div key={reading.slug} className="hover-row">
          <span className="hover-provider">{reading.displayName}</span>
          <span className="hover-tier">
            {reading.tier === null ? 'no data loaded' : meta.tiers[String(reading.tier)]}
          </span>
        </div>
      ))}
    </div>
  );
}
