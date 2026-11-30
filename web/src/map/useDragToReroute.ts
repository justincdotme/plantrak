import nearestPointOnLine from '@turf/nearest-point-on-line';
import { lineString, point } from '@turf/helpers';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';

import type { RouteResult } from '../routing/types';

const GRAB_RADIUS_PX = 12;

export function isReleaseInsideMap(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): boolean {
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  return x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
}

export interface DropRequest {
  lon: number;
  lat: number;
  /** Index in the waypoint list where the new via belongs. */
  insertAt: number;
}

/** Which leg of the route a distance along the line falls in, so the via lands in the right slot. */
function legIndexAt(route: RouteResult, kmAlong: number): number {
  let travelled = 0;
  for (let i = 0; i < route.legs.length; i++) {
    travelled += route.legs[i].distanceMeters / 1000;
    if (kmAlong <= travelled) return i;
  }
  return Math.max(route.legs.length - 1, 0);
}

/**
 * Google-style rerouting: press on the selected route line and drop elsewhere to add a via.
 * MapLibreOverlay does not forward drag events to deck layers, so this listens to MapLibre directly.
 */
export function useDragToReroute(
  map: maplibregl.Map | null,
  route: RouteResult | null,
  onDrop: (request: DropRequest) => void,
): void {
  const dragging = useRef<{ insertAt: number } | null>(null);
  const latest = useRef({ route, onDrop });
  latest.current = { route, onDrop };

  useEffect(() => {
    if (!map) return;

    const handleDown = (event: maplibregl.MapMouseEvent) => {
      const current = latest.current.route;
      if (!current || current.geometry.coordinates.length < 2) return;

      const line = lineString(current.geometry.coordinates);
      const snapped = nearestPointOnLine(line, point([event.lngLat.lng, event.lngLat.lat]), {
        units: 'kilometers',
      });
      const [snapLng, snapLat] = snapped.geometry.coordinates;
      const a = map.project([snapLng, snapLat]);
      const b = map.project(event.lngLat);
      if (Math.hypot(a.x - b.x, a.y - b.y) > GRAB_RADIUS_PX) return;

      const along = snapped.properties.location ?? 0;
      dragging.current = { insertAt: legIndexAt(current, along) + 1 };
      map.dragPan.disable();
      map.getCanvas().style.cursor = 'grabbing';
      event.preventDefault();
    };

    const cancelDrag = () => {
      if (!dragging.current) return;
      dragging.current = null;
      map.dragPan.enable();
      map.getCanvas().style.cursor = '';
    };

    const handleUp = (event: MouseEvent) => {
      const active = dragging.current;
      if (!active) return;
      dragging.current = null;
      map.dragPan.enable();
      map.getCanvas().style.cursor = '';

      const rect = map.getCanvas().getBoundingClientRect();
      if (!isReleaseInsideMap(event.clientX, event.clientY, rect)) return;

      const lngLat = map.unproject([event.clientX - rect.left, event.clientY - rect.top]);
      latest.current.onDrop({
        lon: lngLat.lng,
        lat: lngLat.lat,
        insertAt: active.insertAt,
      });
    };

    map.on('mousedown', handleDown);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('blur', cancelDrag);
    return () => {
      map.off('mousedown', handleDown);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('blur', cancelDrag);
      map.dragPan.enable();
    };
  }, [map]);
}
