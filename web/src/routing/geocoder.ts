import { env } from '../config/env';
import type { Place } from './types';

// Photon response types. All non-OSM fields are optional per the API.
interface PhotonProperties {
  name?: string;
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  country?: string;
  countrycode?: string;
  osm_key: string;
  osm_value: string;
  osm_type: string;
  osm_id: number;
  // Arrives as [west, north, east, south], not GeoJSON [west, south, east, north].
  extent?: [number, number, number, number];
}

interface PhotonFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: PhotonProperties;
}

interface PhotonResponse {
  type: 'FeatureCollection';
  features: PhotonFeature[];
}

/** Normalized bbox in GeoJSON order: [west, south, east, north]. */
export type NormalizedExtent = [number, number, number, number];

/**
 * Photon's `extent` field arrives as [west, north, east, south], which differs
 * from GeoJSON bbox order [west, south, east, north]. Normalize with min/max
 * so downstream `fitBounds` calls get the right corners regardless of input order.
 */
export function normalizeExtent(raw: [number, number, number, number]): NormalizedExtent {
  const [a, b, c, d] = raw;
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

function buildPrimary(props: PhotonProperties): string {
  if (props.name) return props.name;
  if (props.housenumber && props.street) return `${props.housenumber} ${props.street}`;
  if (props.street) return props.street;
  return props.city ?? props.state ?? props.country ?? 'Unknown';
}

function buildSecondary(props: PhotonProperties, primary: string): string {
  const parts: string[] = [];
  for (const field of [props.city, props.county, props.state, props.country]) {
    if (field && field !== primary && !parts.includes(field)) {
      parts.push(field);
    }
  }
  return parts.join(', ');
}

function featureToPlace(feature: PhotonFeature): Place {
  const [lon, lat] = feature.geometry.coordinates;
  const primary = buildPrimary(feature.properties);
  const secondary = buildSecondary(feature.properties, primary);
  return { lat, lon, primary, secondary };
}

// Browsers set the Referer header automatically on fetch calls and refuse
// a scripted User-Agent, so no custom headers are set here. Photon's usage
// policy asks for a descriptive Referer, which the browser provides.

export async function search(
  query: string,
  bias: { lat: number; lon: number },
  signal?: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams({
    q: query,
    limit: '6',
    lang: 'en',
    lat: String(bias.lat),
    lon: String(bias.lon),
    location_bias_scale: '0.4',
  });
  const response = await fetch(`${env.geocoderUrl}/api?${params}`, { signal });
  if (!response.ok) return [];
  const data: PhotonResponse = await response.json();
  return data.features.map(featureToPlace);
}

export async function reverse(lat: number, lon: number, signal?: AbortSignal): Promise<Place> {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    limit: '1',
  });
  const response = await fetch(`${env.geocoderUrl}/reverse?${params}`, { signal });
  if (!response.ok) {
    return { lat, lon, primary: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, secondary: '' };
  }
  const data: PhotonResponse = await response.json();
  if (data.features.length === 0) {
    return { lat, lon, primary: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, secondary: '' };
  }
  return featureToPlace(data.features[0]);
}

const DEBOUNCE_MS = 300;
const MIN_CHARS = 3;

interface DebouncedSearch {
  (query: string, bias: { lat: number; lon: number }): Promise<Place[]>;
  cancel(): void;
}

export function createDebouncedSearch(): DebouncedSearch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;

  const fn = (query: string, bias: { lat: number; lon: number }): Promise<Place[]> => {
    if (timer !== null) clearTimeout(timer);
    if (controller) controller.abort();

    if (query.length < MIN_CHARS) return Promise.resolve([]);

    controller = new AbortController();
    const { signal } = controller;

    return new Promise((resolve) => {
      timer = setTimeout(() => {
        search(query, bias, signal).then(resolve).catch(() => resolve([]));
      }, DEBOUNCE_MS);
    });
  };

  fn.cancel = () => {
    if (timer !== null) clearTimeout(timer);
    if (controller) controller.abort();
  };

  return fn;
}
