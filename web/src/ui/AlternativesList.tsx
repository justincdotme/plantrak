import { useStore } from '../state/store';
import { supportsAlternatives } from '../routing/osrm';

const METERS_PER_MILE = 1609.344;

function formatDistance(meters: number): string {
  const miles = meters / METERS_PER_MILE;
  return `${miles.toFixed(1)} mi`;
}

function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${minutes} min`;
}

export function AlternativesList() {
  const waypoints = useStore((s) => s.waypoints);
  const routes = useStore((s) => s.routes);
  const selectedRouteIndex = useStore((s) => s.selectedRouteIndex);
  const selectRoute = useStore((s) => s.selectRoute);

  const hasVias = waypoints.some((w) => w.role === 'via');

  if (routes.length === 0) return null;

  if (hasVias || !supportsAlternatives(waypoints)) {
    return (
      <div className="alternatives-list">
        <p className="alternatives-note">
          OSRM only offers alternative routes for point-to-point queries without intermediate stops.
        </p>
      </div>
    );
  }

  return (
    <div className="alternatives-list">
      {routes.map((route, i) => (
        <button
          key={i}
          className={`alternative-row ${i === selectedRouteIndex ? 'selected' : ''}`}
          onClick={() => selectRoute(i)}
        >
          <span className="alt-label">Route {i + 1}</span>
          <span className="alt-detail">
            {formatDistance(route.distanceMeters)} &middot; {formatDuration(route.durationSeconds)}
          </span>
        </button>
      ))}
    </div>
  );
}
