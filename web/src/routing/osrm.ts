import { env } from '../config/env';
import type { Waypoint, RouteResult, RouteRequestOptions, RoutingProvider, RouteLeg } from './types';
import { RoutingError } from './types';

const ERROR_MESSAGES: Record<string, string> = {
  NoRoute: 'No route found between the given coordinates.',
  NoSegment: 'One or more coordinates could not be matched to a road segment.',
  TooBig: 'The request coordinates are too far apart for the routing engine.',
  InvalidValue: 'An invalid coordinate or parameter was provided.',
};

/**
 * OSRM only computes alternatives for exactly two-coordinate queries. Its
 * viaroute plugin silently returns a single route when vias are present.
 */
export function supportsAlternatives(waypoints: Waypoint[]): boolean {
  return waypoints.length === 2;
}

interface QueueEntry {
  run: () => void;
}

/**
 * Per-instance throttle that guarantees at least `intervalMs` between requests.
 * Superseded requests (those whose AbortSignal fires before they leave the
 * queue) are dropped without counting toward the rate limit.
 */
class RequestThrottle {
  private queue: QueueEntry[] = [];
  private lastRequestTime = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly intervalMs: number;

  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  schedule<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const entry: QueueEntry = {
        run: () => {
          if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            this.drain();
            return;
          }
          this.lastRequestTime = Date.now();
          fn().then(resolve, reject);
        },
      };

      if (signal) {
        signal.addEventListener('abort', () => {
          const idx = this.queue.indexOf(entry);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            reject(new DOMException('Aborted', 'AbortError'));
          }
        });
      }

      this.queue.push(entry);
      this.drain();
    });
  }

  private drain(): void {
    if (this.queue.length === 0 || this.timer !== null) return;

    const elapsed = Date.now() - this.lastRequestTime;
    const wait = Math.max(0, this.intervalMs - elapsed);

    if (wait === 0) {
      this.runNext();
    } else {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.runNext();
      }, wait);
    }
  }

  private runNext(): void {
    const entry = this.queue.shift();
    entry?.run();
    // Without this the queue stalls after the second request, because nothing else drives it.
    this.drain();
  }
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  legs: { distance: number; duration: number }[];
}

interface OsrmResponse {
  code: string;
  routes?: OsrmRoute[];
}

export class OsrmProvider implements RoutingProvider {
  private throttle: RequestThrottle;

  constructor(intervalMs = 1000) {
    this.throttle = new RequestThrottle(intervalMs);
  }

  async route(waypoints: Waypoint[], options: RouteRequestOptions): Promise<RouteResult[]> {
    if (waypoints.length < 2) {
      throw new RoutingError('At least two waypoints are required.');
    }

    const coords = waypoints.map((w) => `${w.lon},${w.lat}`).join(';');
    const useAlternatives = options.alternatives && supportsAlternatives(waypoints);
    const url =
      `${env.routerUrl}/route/v1/driving/${coords}` +
      `?overview=full&geometries=geojson&alternatives=${useAlternatives}`;

    const data = await this.throttle.schedule(
      () => this.fetchRoute(url, options.signal),
      options.signal,
    );

    if (data.code !== 'Ok') {
      const message = ERROR_MESSAGES[data.code] ?? `Routing failed: ${data.code}`;
      throw new RoutingError(message);
    }

    if (!data.routes || data.routes.length === 0) {
      throw new RoutingError('The server returned no routes.');
    }

    return data.routes.map((r) => ({
      geometry: r.geometry,
      distanceMeters: r.distance,
      durationSeconds: r.duration,
      legs: r.legs.map(
        (l): RouteLeg => ({
          distanceMeters: l.distance,
          durationSeconds: l.duration,
        }),
      ),
    }));
  }

  private async fetchRoute(url: string, signal?: AbortSignal): Promise<OsrmResponse> {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new RoutingError(`Routing server returned HTTP ${response.status}`);
    }
    return response.json() as Promise<OsrmResponse>;
  }
}
