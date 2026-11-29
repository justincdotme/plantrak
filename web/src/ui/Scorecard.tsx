import type { CoverageMeta } from '../coverage/meta';
import type { ProviderRamps } from '../coverage/rampCache';
import type { RouteResult, Waypoint } from '../routing/types';
import { scorecardCsv, gapsGeoJson, routeGeoJson, downloadText } from '../scoring/exports';
import { OBJECTIVES, OBJECTIVE_LABELS, rank } from '../scoring/objectives';
import type { Objective, ProviderScore, Sample } from '../scoring/types';
import { useStore } from '../state/store';
import { StripChart } from './StripChart';
import { SummaryTable } from './SummaryTable';

interface Props {
  scores: Record<string, ProviderScore>;
  samples: Sample[];
  meta: CoverageMeta;
  ramps: ProviderRamps;
  route: RouteResult;
  waypoints: Waypoint[];
  onSeek?: (sample: Sample) => void;
}

export function Scorecard({ scores, samples, meta, ramps, route, waypoints, onSeek }: Props) {
  const objective = useStore((s) => s.objective);
  const setObjective = useStore((s) => s.setObjective);
  const scoreProgress = useStore((s) => s.scoreProgress);
  const scoreError = useStore((s) => s.scoreError);

  const slugs = Object.keys(scores);
  if (slugs.length === 0) {
    return scoreError ? (
      <p className="scorecard-empty error">Could not score this route: {scoreError}</p>
    ) : (
      <p className="scorecard-empty">Score a route to see the coverage comparison.</p>
    );
  }

  const ranked = rank(scores, objective);
  const winnerSlug = ranked[0];
  const winnerMeta = meta.providers.find((p) => p.slug === winnerSlug);
  const winnerName = winnerMeta?.displayName ?? winnerSlug;

  const handleExportCsv = () => {
    downloadText('scorecard.csv', 'text/csv', scorecardCsv(scores, meta));
  };

  const handleExportGaps = () => {
    const geojson = gapsGeoJson(scores, samples);
    downloadText('gaps.geojson', 'application/geo+json', JSON.stringify(geojson, null, 2));
  };

  const handleExportRoute = () => {
    const geojson = routeGeoJson(route, waypoints);
    downloadText('route.geojson', 'application/geo+json', JSON.stringify(geojson, null, 2));
  };

  return (
    <section className="panel scorecard">
      {scoreProgress !== null && (
        <div className="score-progress">
          <div className="score-progress-bar" style={{ width: `${Math.round(scoreProgress * 100)}%` }} />
        </div>
      )}

      <div className="scorecard-winner">
        <span className="winner-label">Winner:</span>
        <strong className="winner-name">{winnerName}</strong>
        <select
          className="objective-select"
          value={objective}
          onChange={(e) => setObjective(e.target.value as Objective)}
          aria-label="Scoring objective"
        >
          {OBJECTIVES.map((obj) => (
            <option key={obj} value={obj}>
              {OBJECTIVE_LABELS[obj]}
            </option>
          ))}
        </select>
      </div>

      <StripChart scores={scores} samples={samples} meta={meta} ramps={ramps} onSeek={onSeek} />

      <SummaryTable scores={scores} meta={meta} ramps={ramps} order={ranked} />

      <div className="scorecard-exports">
        <button type="button" onClick={handleExportCsv}>CSV</button>
        <button type="button" onClick={handleExportGaps}>Gaps GeoJSON</button>
        <button type="button" onClick={handleExportRoute}>Route GeoJSON</button>
      </div>
    </section>
  );
}
