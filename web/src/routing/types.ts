import type { LineString } from 'geojson';

export type WaypointRole = 'start' | 'via' | 'end';

export interface Waypoint {
  id: string;
  lat: number;
  lon: number;
  label: string;
  role: WaypointRole;
}

export interface Place {
  lat: number;
  lon: number;
  primary: string;
  secondary: string;
}

export interface RouteLeg {
  distanceMeters: number;
  durationSeconds: number;
}

export interface RouteResult {
  geometry: LineString;
  distanceMeters: number;
  durationSeconds: number;
  legs: RouteLeg[];
}

export interface RouteRequestOptions {
  alternatives: boolean;
  signal?: AbortSignal;
}

export interface RoutingProvider {
  route(waypoints: Waypoint[], options: RouteRequestOptions): Promise<RouteResult[]>;
}

export class RoutingError extends Error {}

/** An empty box in the route builder holds a waypoint with no coordinates yet. */
export const UNLOCATED = Number.NaN;

export function isLocated(waypoint: Waypoint): boolean {
  return Number.isFinite(waypoint.lat) && Number.isFinite(waypoint.lon);
}
