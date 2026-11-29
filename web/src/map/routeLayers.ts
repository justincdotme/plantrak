import { PathLayer, ScatterplotLayer } from '@deck.gl/layers';
import type { Layer, PickingInfo } from '@deck.gl/core';

import type { RouteResult } from '../routing/types';

const SELECTED_COLOR: [number, number, number, number] = [26, 86, 219, 235];
const ALTERNATE_COLOR: [number, number, number, number] = [110, 120, 140, 120];
const HIGHLIGHT_COLOR: [number, number, number, number] = [250, 204, 21, 255];

export interface RouteLayerOptions {
  routes: RouteResult[];
  selectedIndex: number;
  beforeId?: string;
  highlight?: { lon: number; lat: number } | null;
  onSelectRoute?: (index: number) => void;
  onRoutePointerDown?: (info: PickingInfo) => void;
}

export function markerLabel(index: number, total: number): string {
  if (index === 0) return 'A';
  if (index === total - 1) return 'B';
  return String(index);
}

export function buildRouteLayers({
  routes,
  selectedIndex,
  beforeId,
  highlight,
  onSelectRoute,
  onRoutePointerDown,
}: RouteLayerOptions): Layer[] {
  const layers: Layer[] = [];
  const alternates = routes
    .map((route, index) => ({ route, index }))
    .filter(({ index }) => index !== selectedIndex);

  if (alternates.length) {
    layers.push(
      new PathLayer({
        id: 'route-alternates',
        data: alternates,
        beforeId,
        pickable: true,
        widthUnits: 'pixels',
        widthMinPixels: 4,
        getPath: (d: { route: RouteResult }) => d.route.geometry.coordinates as [number, number][],
        getColor: ALTERNATE_COLOR,
        getWidth: 4,
        onClick: (info: PickingInfo) => {
          const picked = info.object as { index: number } | undefined;
          if (picked) onSelectRoute?.(picked.index);
          return Boolean(picked);
        },
      }),
    );
  }

  const selected = routes[selectedIndex];
  if (selected) {
    layers.push(
      new PathLayer({
        id: 'route-selected',
        data: [selected],
        beforeId,
        pickable: true,
        widthUnits: 'pixels',
        widthMinPixels: 6,
        getPath: (d: RouteResult) => d.geometry.coordinates as [number, number][],
        getColor: SELECTED_COLOR,
        getWidth: 6,
        onDragStart: onRoutePointerDown,
      }),
    );
  }

  if (highlight) {
    layers.push(
      new ScatterplotLayer({
        id: 'route-highlight',
        data: [highlight],
        beforeId,
        radiusUnits: 'pixels',
        getPosition: (d: { lon: number; lat: number }) => [d.lon, d.lat],
        getRadius: 8,
        getFillColor: HIGHLIGHT_COLOR,
        stroked: true,
        getLineColor: [30, 30, 30, 255],
        lineWidthMinPixels: 2,
      }),
    );
  }

  return layers;
}
