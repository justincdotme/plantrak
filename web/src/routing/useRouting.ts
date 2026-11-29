import { useEffect, useMemo, useRef } from 'react';

import { useStore } from '../state/store';
import { OsrmProvider, supportsAlternatives } from './osrm';
import { isLocated, RoutingError } from './types';

/**
 * Stable key derived from routing-relevant waypoint data only (coordinates
 * and order). Label changes from reverse-geocode do not appear here, so they
 * cannot abort an in-flight OSRM request or force a redundant round trip.
 */
export function waypointRouteKey(waypoints: { lat: number; lon: number }[]): string {
  return waypoints.map((w) => `${w.lat},${w.lon}`).join(';');
}

/** Re-routes whenever the waypoint coordinates change, canceling any request it supersedes. */
export function useRouting(): void {
  const waypoints = useStore((s) => s.waypoints);
  const setRoutes = useStore((s) => s.setRoutes);
  const setRouteStatus = useStore((s) => s.setRouteStatus);
  const provider = useMemo(() => new OsrmProvider(), []);
  const inFlight = useRef<AbortController | null>(null);

  const routeKey = waypointRouteKey(waypoints);

  useEffect(() => {
    inFlight.current?.abort();

    const currentWaypoints = useStore.getState().waypoints;
    const located = currentWaypoints.filter(isLocated);
    if (located.length < 2 || located.length !== currentWaypoints.length) {
      setRoutes([]);
      setRouteStatus('idle');
      return;
    }

    const controller = new AbortController();
    inFlight.current = controller;
    setRouteStatus('loading');

    provider
      .route(located, {
        alternatives: supportsAlternatives(located),
        signal: controller.signal,
      })
      .then((routes) => {
        if (!controller.signal.aborted) setRoutes(routes);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof RoutingError || error instanceof Error
            ? error.message
            : 'routing failed';
        setRouteStatus('error', message);
      });

    return () => controller.abort();
  }, [routeKey, provider, setRoutes, setRouteStatus]);
}
