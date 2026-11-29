import { isLocated } from '../routing/types';
import type { Waypoint } from '../routing/types';
import type { Objective } from '../scoring/types';
import { newWaypointId } from './store';
import type { Environment } from './store';

export interface HashState {
  waypoints: Waypoint[];
  selectedRouteIndex: number;
  providersEnabled: string[];
  environment: Environment;
  corridorOn: boolean;
  corridorKm: number;
  tierFloor: number;
  objective: Objective;
}

function encodeWaypoint(w: Waypoint): string {
  return `${w.lat.toFixed(6)},${w.lon.toFixed(6)},${encodeURIComponent(w.label)}`;
}

function decodeWaypoint(value: string, role: Waypoint['role']): Waypoint | null {
  const parts = value.split(',');
  if (parts.length < 2) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { id: newWaypointId(), lat, lon, label: parts.slice(2).join(','), role };
}

export function encodeHash(state: HashState): string {
  const params: string[] = [];
  const [start, ...rest] = state.waypoints.filter(isLocated);
  const end = rest.length ? rest[rest.length - 1] : undefined;
  const vias = rest.slice(0, -1);

  if (start) params.push(`s=${encodeWaypoint(start)}`);
  for (const via of vias) params.push(`v=${encodeWaypoint(via)}`);
  if (end) params.push(`e=${encodeWaypoint(end)}`);

  params.push(`alt=${state.selectedRouteIndex}`);
  params.push(`p=${state.providersEnabled.join(',')}`);
  params.push(`env=${state.environment}`);
  params.push(`cor=${state.corridorOn ? state.corridorKm : 'off'}`);
  params.push(`floor=${state.tierFloor}`);
  params.push(`obj=${state.objective}`);
  return `#${params.join('&')}`;
}

export function decodeHash(hash: string): Partial<HashState> | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  const params = new URLSearchParams(raw);

  const waypoints: Waypoint[] = [];
  const start = params.get('s');
  if (start) {
    const w = decodeWaypoint(start, 'start');
    if (w) waypoints.push(w);
  }
  for (const via of params.getAll('v')) {
    const w = decodeWaypoint(via, 'via');
    if (w) waypoints.push(w);
  }
  const end = params.get('e');
  if (end) {
    const w = decodeWaypoint(end, 'end');
    if (w) waypoints.push(w);
  }

  const out: Partial<HashState> = {};
  if (waypoints.length) out.waypoints = waypoints;

  const alt = Number(params.get('alt'));
  if (Number.isInteger(alt) && alt >= 0) out.selectedRouteIndex = alt;

  const providers = params.get('p');
  if (providers !== null) out.providersEnabled = providers ? providers.split(',') : [];

  const env = params.get('env');
  if (env === 'vehicle' || env === 'outdoor') out.environment = env;

  const corridor = params.get('cor');
  if (corridor === 'off') out.corridorOn = false;
  else if (corridor !== null) {
    const km = Number(corridor);
    if (Number.isFinite(km) && km > 0) {
      out.corridorOn = true;
      out.corridorKm = km;
    }
  }

  const floor = Number(params.get('floor'));
  if (Number.isInteger(floor) && floor >= 0) out.tierFloor = floor;

  const objective = params.get('obj');
  if (objective === 'min_no_coverage' || objective === 'max_5g' || objective === 'max_voice') {
    out.objective = objective;
  }

  return out;
}
