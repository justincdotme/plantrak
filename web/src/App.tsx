import type { Layer } from '@deck.gl/core';
import * as maplibregl from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import buffer from '@turf/buffer';
import { lineString } from '@turf/helpers';

import { buildProviderRamps } from './coverage/rampCache';
import { getLookupContext } from './coverage/tileLookup';
import type { LookupContext } from './coverage/tileLookup';
import { useCoverage } from './coverage/useCoverage';
import { buildCoverageLayers, downsampleCoords } from './map/coverageLayers';
import { HoverTooltip } from './map/HoverTooltip';
import type { HoverPoint } from './map/HoverTooltip';
import { MapView } from './map/MapView';
import type { MapReady } from './map/MapView';
import { buildRouteLayers, markerLabel } from './map/routeLayers';
import { useDragToReroute } from './map/useDragToReroute';
import type { DropRequest } from './map/useDragToReroute';
import { reverse } from './routing/geocoder';
import { isLocated } from './routing/types';
import { useRouting } from './routing/useRouting';
import { useScoring } from './scoring/useScoring';
import type { Sample } from './scoring/types';
import { newWaypointId, selectedRoute, useStore } from './state/store';
import { decodeHash, encodeHash } from './state/urlHash';
import { Sidebar } from './ui/Sidebar';

const INITIAL_CENTER: [number, number] = [-118.5, 39.0];
const INITIAL_ZOOM = 5.4;

export function App() {
  const coverage = useCoverage();
  const [context, setContext] = useState<LookupContext | null>(null);
  const [ready, setReady] = useState<MapReady | null>(null);
  const [center, setCenter] = useState<[number, number]>(INITIAL_CENTER);
  const [hover, setHover] = useState<HoverPoint | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const hydrated = useRef(false);

  // Granular selectors: a whole-store subscription would rebuild every deck layer on each
  // mousemove, because hoverMile changes constantly while scrubbing the strip chart.
  const route = useStore(selectedRoute);
  const routes = useStore((s) => s.routes);
  const selectedRouteIndex = useStore((s) => s.selectedRouteIndex);
  const waypoints = useStore((s) => s.waypoints);
  const providersEnabled = useStore((s) => s.providersEnabled);
  const environment = useStore((s) => s.environment);
  const tierFloor = useStore((s) => s.tierFloor);
  const corridorOn = useStore((s) => s.corridorOn);
  const corridorKm = useStore((s) => s.corridorKm);
  const objective = useStore((s) => s.objective);
  const hoverMile = useStore((s) => s.hoverMile);
  const selectRoute = useStore((s) => s.selectRoute);
  const samples = useScoring(context);
  useRouting();

  useEffect(() => {
    if (coverage.status !== 'ready') return;
    getLookupContext().then(setContext).catch(() => setContext(null));
  }, [coverage.status]);

  // Hydrate from the shareable hash once, before the first routing request goes out.
  useEffect(() => {
    if (coverage.status !== 'ready' || hydrated.current) return;
    hydrated.current = true;
    const fromHash = decodeHash(window.location.hash);
    const defaults = coverage.data.meta.providers.map((p) => p.slug);
    const actions = useStore.getState();
    actions.setProvidersEnabled(fromHash?.providersEnabled ?? defaults);
    if (fromHash?.waypoints?.length) actions.setWaypoints(fromHash.waypoints);
    if (fromHash?.environment) actions.setEnvironment(fromHash.environment);
    if (fromHash?.tierFloor !== undefined) actions.setTierFloor(fromHash.tierFloor);
    if (fromHash?.corridorOn !== undefined) actions.setCorridorOn(fromHash.corridorOn);
    if (fromHash?.corridorKm !== undefined) actions.setCorridorKm(fromHash.corridorKm);
    if (fromHash?.objective) actions.setObjective(fromHash.objective);
    if (fromHash?.selectedRouteIndex !== undefined) {
      actions.selectRoute(fromHash.selectedRouteIndex);
    }
  }, [coverage]);

  useEffect(() => {
    if (!hydrated.current) return;
    const hash = encodeHash({
      waypoints,
      selectedRouteIndex,
      providersEnabled,
      environment,
      corridorOn,
      corridorKm,
      tierFloor,
      objective,
    });
    window.history.replaceState(null, '', hash);
  }, [
    waypoints,
    selectedRouteIndex,
    providersEnabled,
    environment,
    corridorOn,
    corridorKm,
    tierFloor,
    objective,
  ]);

  const handleDrop = useCallback(
    async ({ lon, lat, insertAt }: DropRequest) => {
      const id = newWaypointId();
      useStore.getState().insertVia({ id, lat, lon, label: 'Via point', role: 'via' }, insertAt);
      try {
        const place = await reverse(lat, lon);
        useStore.getState().upsertWaypoint({ id, lat, lon, label: place.primary, role: 'via' });
      } catch {
        // A failed reverse geocode leaves the generic label; the via itself is still valid.
      }
    },
    [],
  );
  useDragToReroute(ready?.map ?? null, route, handleDrop);

  // MapLibre markers because deck.gl ScatterplotLayer/TextLayer has no drag support.
  useEffect(() => {
    const map = ready?.map;
    if (!map) return;

    const located = waypoints.filter(isLocated);
    const markers: maplibregl.Marker[] = [];

    for (let i = 0; i < located.length; i++) {
      const wp = located[i];
      const el = document.createElement('div');
      el.className = 'waypoint-marker-pin';
      el.textContent = markerLabel(i, located.length);

      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat();
        const id = wp.id;
        useStore.getState().upsertWaypoint({
          id,
          lat: lngLat.lat,
          lon: lngLat.lng,
          label: wp.label,
          role: wp.role,
        });
        reverse(lngLat.lat, lngLat.lng)
          .then((place) => {
            useStore.getState().upsertWaypoint({
              id,
              lat: lngLat.lat,
              lon: lngLat.lng,
              label: place.primary,
              role: wp.role,
            });
          })
          .catch(() => {
            // Failed reverse geocode keeps the existing label.
          });
      });

      markers.push(marker);
    }

    return () => {
      for (const m of markers) m.remove();
    };
  }, [ready, waypoints]);

  useEffect(() => {
    const map = ready?.map;
    if (!map) return;
    const onMove = (event: maplibregl.MapMouseEvent) => {
      setHover({
        lon: event.lngLat.lng,
        lat: event.lngLat.lat,
        x: event.point.x,
        y: event.point.y,
      });
    };
    const onLeave = () => setHover(null);
    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);
    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', onLeave);
    };
  }, [ready]);

  const meta = coverage.status === 'ready' ? coverage.data.meta : null;
  const ramps = useMemo(() => (meta ? buildProviderRamps(meta) : {}), [meta]);

  const corridorMask = useMemo(() => {
    if (!corridorOn || !route) return null;
    const coords = route.geometry.coordinates;
    if (coords.length < 2) return null;
    const simplified = downsampleCoords(coords);
    return buffer(lineString(simplified), corridorKm, { units: 'kilometers' }) ?? null;
  }, [route, corridorKm, corridorOn]);

  const coverageLayers = useMemo<Layer[]>(() => {
    if (!meta) return [];
    return buildCoverageLayers({
      meta,
      ramps,
      providersEnabled,
      environment,
      tierFloor,
      corridorMask,
      beforeId: ready?.beforeId,
    });
  }, [meta, ramps, providersEnabled, environment, tierFloor, corridorMask, ready]);

  const routeLayers = useMemo<Layer[]>(
    () =>
      buildRouteLayers({
        routes,
        selectedIndex: selectedRouteIndex,
        beforeId: ready?.beforeId,
        highlight: hoverSample(samples, hoverMile),
        onSelectRoute: selectRoute,
      }),
    [routes, selectedRouteIndex, ready, samples, hoverMile, selectRoute],
  );

  const layers = useMemo(
    () => [...coverageLayers, ...routeLayers],
    [coverageLayers, routeLayers],
  );

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev);
    // No CSS transition, so the layout reflows synchronously. A rAF gives
    // the browser one frame to apply the new width before we measure.
    requestAnimationFrame(() => ready?.map.resize());
  }, [ready]);

  const seek = useCallback(
    (sample: Sample) => {
      ready?.map.flyTo({ center: [sample.lon, sample.lat], zoom: 11 });
    },
    [ready],
  );

  if (coverage.status === 'loading') {
    return <div className="loading">Loading coverage data...</div>;
  }
  if (coverage.status === 'error') {
    return <div className="error-notice">{coverage.message}</div>;
  }

  return (
    <div className="app">
      {sidebarOpen && (
        <Sidebar
          meta={coverage.data.meta}
          ramps={ramps}
          samples={samples}
          mapCenter={{ lat: center[1], lon: center[0] }}
          onSeek={seek}
        />
      )}
      <div className="map-area">
        <button
          className="sidebar-toggle"
          onClick={toggleSidebar}
          aria-label={sidebarOpen ? 'Hide panel' : 'Show panel'}
          aria-expanded={sidebarOpen}
        >
          {sidebarOpen ? '◀' : '▶'}
        </button>
        <MapView
          layers={layers}
          initialCenter={INITIAL_CENTER}
          initialZoom={INITIAL_ZOOM}
          onReady={setReady}
          onMoveEnd={setCenter}
        />
        {context && (
          <HoverTooltip
            point={hover}
            meta={coverage.data.meta}
            context={context}
            providersEnabled={providersEnabled}
            environment={environment}
          />
        )}
      </div>
    </div>
  );
}

function hoverSample(samples: Sample[], mile: number | null): { lon: number; lat: number } | null {
  if (mile === null || !samples.length) return null;
  let best = samples[0];
  for (const sample of samples) {
    if (Math.abs(sample.mile - mile) < Math.abs(best.mile - mile)) best = sample;
  }
  return { lon: best.lon, lat: best.lat };
}
