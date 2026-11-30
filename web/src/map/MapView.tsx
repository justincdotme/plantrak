import { MapLibreOverlay } from '@deck.gl/maplibre';
import type { Layer } from '@deck.gl/core';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';

import { env } from '../config/env';
import { registerPmtilesProtocol } from './pmtilesProtocol';

import 'maplibre-gl/dist/maplibre-gl.css';

// MapLibre resolves its worker relative to its own module, a path that no longer exists once
// the bundler inlines that module, so basemap tiles would never parse.
maplibregl.setWorkerUrl(maplibreWorkerUrl);

export interface MapReady {
  map: maplibregl.Map;
  /** Id of the style's first symbol layer, so coverage fills draw beneath labels. */
  beforeId: string | undefined;
}

interface Props {
  layers: Layer[];
  initialCenter: [number, number];
  initialZoom: number;
  onReady?: (ready: MapReady) => void;
  onMoveEnd?: (center: [number, number]) => void;
}

export function MapView({ layers, initialCenter, initialZoom, onReady, onMoveEnd }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const overlay = useRef<MapLibreOverlay | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    registerPmtilesProtocol();

    const map = new maplibregl.Map({
      container: container.current,
      style: env.basemapStyle,
      center: initialCenter,
      zoom: initialZoom,
      // Interleaved deck.gl layers render into MapLibre's own context, where MSAA visibly
      // cleans up the hex-edged coverage boundaries.
      canvasContextAttributes: { antialias: true },
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');

    const moveEnd = () => {
      const c = map.getCenter();
      onMoveEnd?.([c.lng, c.lat]);
    };
    map.on('moveend', moveEnd);

    let disposed = false;
    // resolveLayerGroups silently drops layers added before the style loads, so the overlay
    // cannot be attached any earlier.
    map.once('style.load', () => {
      if (disposed) return;
      const beforeId = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
      const deck = new MapLibreOverlay({ interleaved: true, layers: [] });
      map.addControl(deck);
      overlay.current = deck;
      setReady(true);
      onReady?.({ map, beforeId });
    });

    return () => {
      disposed = true;
      map.off('moveend', moveEnd);
      overlay.current = null;
      map.remove();
    };
    // Created once by contract: center and zoom are initial values, not live bindings.
  }, []);

  useEffect(() => {
    if (ready) overlay.current?.setProps({ layers });
  }, [layers, ready]);

  return <div ref={container} className="map-canvas" />;
}
