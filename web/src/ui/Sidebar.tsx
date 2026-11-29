import type { CoverageMeta } from '../coverage/meta';
import type { ProviderRamps } from '../coverage/rampCache';
import { selectedRoute, useStore } from '../state/store';
import type { Sample } from '../scoring/types';
import { AlternativesList } from './AlternativesList';
import { Footer } from './Footer';
import { LegendPanel } from './LegendPanel';
import { RouteBuilder } from './RouteBuilder';
import { Scorecard } from './Scorecard';

interface Props {
  meta: CoverageMeta;
  ramps: ProviderRamps;
  samples: Sample[];
  mapCenter: { lat: number; lon: number };
  onSeek: (sample: Sample) => void;
}

export function Sidebar({ meta, ramps, samples, mapCenter, onSeek }: Props) {
  const route = useStore(selectedRoute);
  const waypoints = useStore((s) => s.waypoints);
  const scores = useStore((s) => s.scores);
  const routeStatus = useStore((s) => s.routeStatus);
  const routeError = useStore((s) => s.routeError);

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <h1>coverage-route</h1>
        <p className="tagline">Which carrier covers your drive?</p>
      </header>

      <RouteBuilder mapCenter={mapCenter} />

      {routeStatus === 'loading' && <p className="status">Finding a route...</p>}
      {routeStatus === 'error' && <p className="status error">{routeError}</p>}

      <AlternativesList />

      <LegendPanel meta={meta} ramps={ramps} />

      {route ? (
        <Scorecard
          scores={scores}
          samples={samples}
          meta={meta}
          ramps={ramps}
          route={route}
          waypoints={waypoints}
          onSeek={onSeek}
        />
      ) : (
        <section className="panel">
          <h2>Scorecard</h2>
          <p className="hint">Pick a start and a destination to score a route.</p>
        </section>
      )}

      <Footer meta={meta} />
    </aside>
  );
}
