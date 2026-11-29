import { create } from 'zustand';

import type { RouteResult, Waypoint } from '../routing/types';
import type { Objective, ProviderScore } from '../scoring/types';

export type Environment = 'vehicle' | 'outdoor';
export type RouteStatus = 'idle' | 'loading' | 'ready' | 'error';

export const DEFAULT_CORRIDOR_KM = 5;

let waypointSeq = 0;
export function newWaypointId(): string {
  waypointSeq += 1;
  return `wp-${waypointSeq}`;
}

interface AppState {
  waypoints: Waypoint[];
  routes: RouteResult[];
  selectedRouteIndex: number;
  routeStatus: RouteStatus;
  routeError: string | null;

  providersEnabled: string[];
  environment: Environment;
  tierFloor: number;
  corridorOn: boolean;
  corridorKm: number;

  objective: Objective;
  scores: Record<string, ProviderScore>;
  scoreProgress: number | null;
  scoreError: string | null;
  hoverMile: number | null;

  setWaypoints(waypoints: Waypoint[]): void;
  upsertWaypoint(waypoint: Waypoint): void;
  removeWaypoint(id: string): void;
  moveWaypoint(from: number, to: number): void;
  insertVia(waypoint: Waypoint, index: number): void;
  swapEnds(): void;

  setRoutes(routes: RouteResult[]): void;
  selectRoute(index: number): void;
  setRouteStatus(status: RouteStatus, error?: string | null): void;

  setProvidersEnabled(slugs: string[]): void;
  toggleProvider(slug: string): void;
  setEnvironment(environment: Environment): void;
  setTierFloor(tier: number): void;
  setCorridorOn(on: boolean): void;
  setCorridorKm(km: number): void;

  setObjective(objective: Objective): void;
  setScores(scores: Record<string, ProviderScore>): void;
  setScoreProgress(progress: number | null): void;
  setScoreError(message: string | null): void;
  setHoverMile(mile: number | null): void;
}

/** Roles are derived from position so reordering never leaves a stale start or end marker. */
function withRoles(waypoints: Waypoint[]): Waypoint[] {
  return waypoints.map((w, i) => ({
    ...w,
    role: i === 0 ? 'start' : i === waypoints.length - 1 ? 'end' : 'via',
  }));
}

export const useStore = create<AppState>((set, get) => ({
  waypoints: [],
  routes: [],
  selectedRouteIndex: 0,
  routeStatus: 'idle',
  routeError: null,

  providersEnabled: [],
  environment: 'vehicle',
  tierFloor: 0,
  corridorOn: true,
  corridorKm: DEFAULT_CORRIDOR_KM,

  objective: 'min_no_coverage',
  scores: {},
  scoreProgress: null,
  scoreError: null,
  hoverMile: null,

  setWaypoints: (waypoints) => set({ waypoints: withRoles(waypoints) }),
  upsertWaypoint: (waypoint) =>
    set((s) => {
      const next = s.waypoints.slice();
      const at = next.findIndex((w) => w.id === waypoint.id);
      if (at === -1) next.push(waypoint);
      else next[at] = waypoint;
      return { waypoints: withRoles(next) };
    }),
  removeWaypoint: (id) =>
    set((s) => ({ waypoints: withRoles(s.waypoints.filter((w) => w.id !== id)) })),
  moveWaypoint: (from, to) =>
    set((s) => {
      const next = s.waypoints.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { waypoints: withRoles(next) };
    }),
  insertVia: (waypoint, index) =>
    set((s) => {
      const next = s.waypoints.slice();
      next.splice(index, 0, waypoint);
      return { waypoints: withRoles(next) };
    }),
  swapEnds: () =>
    set((s) => {
      if (s.waypoints.length < 2) return {};
      const next = s.waypoints.slice().reverse();
      return { waypoints: withRoles(next) };
    }),

  setRoutes: (routes) =>
    set({
      routes,
      selectedRouteIndex: Math.min(get().selectedRouteIndex, Math.max(routes.length - 1, 0)),
      routeStatus: 'ready',
      routeError: null,
    }),
  selectRoute: (index) => set({ selectedRouteIndex: index }),
  setRouteStatus: (status, error = null) => set({ routeStatus: status, routeError: error }),

  setProvidersEnabled: (slugs) => set({ providersEnabled: slugs }),
  toggleProvider: (slug) =>
    set((s) => ({
      providersEnabled: s.providersEnabled.includes(slug)
        ? s.providersEnabled.filter((p) => p !== slug)
        : [...s.providersEnabled, slug],
    })),
  setEnvironment: (environment) => set({ environment }),
  setTierFloor: (tierFloor) => set({ tierFloor }),
  setCorridorOn: (corridorOn) => set({ corridorOn }),
  setCorridorKm: (corridorKm) => set({ corridorKm }),

  setObjective: (objective) => set({ objective }),
  setScores: (scores) => set({ scores }),
  setScoreProgress: (scoreProgress) => set({ scoreProgress }),
  setScoreError: (scoreError) => set({ scoreError }),
  setHoverMile: (hoverMile) => set({ hoverMile }),
}));

export function selectedRoute(state: AppState): RouteResult | null {
  return state.routes[state.selectedRouteIndex] ?? null;
}
