import { useCallback, useMemo, useRef } from 'react';

import type { CoverageMeta } from '../coverage/meta';
import type { ProviderRamps } from '../coverage/rampCache';
import { useStore } from '../state/store';
import type { ProviderScore, Sample } from '../scoring/types';

interface Props {
  scores: Record<string, ProviderScore>;
  samples: Sample[];
  meta: CoverageMeta;
  ramps: ProviderRamps;
  onSeek?: (sample: Sample) => void;
}

const ROW_HEIGHT = 24;
const LABEL_WIDTH = 80;
const AXIS_HEIGHT = 22;
const PADDING_RIGHT = 8;
const HATCH_ID = 'strip-unknown-hatch';

export interface Run {
  startMile: number;
  endMile: number;
  tier: number | null;
}

/**
 * A run ends where the next one begins, not at its own last sample. Ending it at the last
 * sample would give every single-sample run zero width, hiding exactly the short dead zones
 * this chart exists to show.
 */
export function collapseRuns(series: (number | null)[], samples: Sample[]): Run[] {
  if (series.length === 0) return [];
  const runs: Run[] = [];
  let currentTier = series[0];
  let startIdx = 0;

  for (let i = 1; i < series.length; i++) {
    if (series[i] !== currentTier) {
      runs.push({
        startMile: samples[startIdx].mile,
        endMile: samples[i].mile,
        tier: currentTier,
      });
      currentTier = series[i];
      startIdx = i;
    }
  }
  runs.push({
    startMile: samples[startIdx].mile,
    endMile: samples[series.length - 1].mile,
    tier: currentTier,
  });

  return runs;
}

function niceTickInterval(totalMiles: number): number {
  const rough = totalMiles / 8;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  if (residual <= 1) return magnitude;
  if (residual <= 2) return 2 * magnitude;
  if (residual <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

export function StripChart({ scores, samples, meta, ramps, onSeek }: Props) {
  const hoverMile = useStore((s) => s.hoverMile);
  const setHoverMile = useStore((s) => s.setHoverMile);
  const containerRef = useRef<HTMLDivElement>(null);

  const providerOrder = meta.providers.map((p) => p.slug);
  const totalMiles = samples.length > 0 ? samples[samples.length - 1].mile : 0;

  const chartWidth = 600;
  const svgWidth = LABEL_WIDTH + chartWidth + PADDING_RIGHT;
  const rowCount = providerOrder.filter((slug) => scores[slug]).length;
  const svgHeight = rowCount * ROW_HEIGHT + AXIS_HEIGHT;

  const tickInterval = useMemo(() => niceTickInterval(totalMiles), [totalMiles]);

  const mileToX = useCallback(
    (mile: number) => LABEL_WIDTH + (totalMiles > 0 ? (mile / totalMiles) * chartWidth : 0),
    [totalMiles],
  );

  const xToMile = useCallback(
    (x: number) => (totalMiles > 0 ? ((x - LABEL_WIDTH) / chartWidth) * totalMiles : 0),
    [totalMiles],
  );

  const nearestSample = useCallback(
    (mile: number): Sample | null => {
      if (samples.length === 0) return null;
      let best = samples[0];
      let bestDist = Math.abs(mile - best.mile);
      for (let i = 1; i < samples.length; i++) {
        const d = Math.abs(mile - samples[i].mile);
        if (d < bestDist) {
          best = samples[i];
          bestDist = d;
        }
      }
      return best;
    },
    [samples],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const svg = e.currentTarget;
      const rect = svg.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const mile = xToMile(x);
      if (mile >= 0 && mile <= totalMiles) {
        setHoverMile(mile);
      }
    },
    [xToMile, totalMiles, setHoverMile],
  );

  const handlePointerLeave = useCallback(() => {
    setHoverMile(null);
  }, [setHoverMile]);

  const handleClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (!onSeek) return;
      const svg = e.currentTarget;
      const rect = svg.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const mile = xToMile(x);
      const sample = nearestSample(mile);
      if (sample) onSeek(sample);
    },
    [onSeek, xToMile, nearestSample],
  );

  if (totalMiles === 0) return null;

  const ticks: number[] = [];
  for (let m = 0; m <= totalMiles; m += tickInterval) {
    ticks.push(m);
  }

  let rowIndex = 0;

  return (
    <div className="strip-chart" ref={containerRef}>
      <svg
        width="100%"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="img"
        aria-label="Coverage strip chart comparing providers along the route"
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={handleClick}
        style={{ cursor: onSeek ? 'crosshair' : 'default' }}
      >
        <defs>
          <pattern
            id={HATCH_ID}
            patternUnits="userSpaceOnUse"
            width="6"
            height="6"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="#e5e5e5" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#bbb" strokeWidth="1.5" />
          </pattern>
        </defs>

        {providerOrder.map((slug) => {
          const score = scores[slug];
          if (!score) return null;
          const providerMeta = meta.providers.find((p) => p.slug === slug);
          const displayName = providerMeta?.displayName ?? slug;
          const providerRamp = ramps[slug] ?? {};
          const runs = collapseRuns(score.series, samples);
          const y = rowIndex * ROW_HEIGHT;
          rowIndex++;

          return (
            <g key={slug}>
              <title>
                {displayName}: {score.totalMiles.toFixed(1)} miles scored
              </title>
              <text
                x={LABEL_WIDTH - 6}
                y={y + ROW_HEIGHT / 2}
                textAnchor="end"
                dominantBaseline="central"
                className="strip-label"
              >
                {displayName}
              </text>
              {runs.map((run, i) => {
                const x1 = mileToX(run.startMile);
                const x2 = mileToX(run.endMile);
                const w = Math.max(x2 - x1, 0.5);

                let fill: string;
                if (run.tier === null) {
                  fill = `url(#${HATCH_ID})`;
                } else if (run.tier === 0) {
                  fill = '#2a2a2a';
                } else {
                  fill = providerRamp[run.tier]?.css ?? '#888';
                }

                return (
                  <rect
                    key={i}
                    x={x1}
                    y={y + 2}
                    width={w}
                    height={ROW_HEIGHT - 4}
                    fill={fill}
                    rx={1}
                  />
                );
              })}
            </g>
          );
        })}

        {/* x-axis */}
        <g>
          <line
            x1={LABEL_WIDTH}
            y1={rowCount * ROW_HEIGHT}
            x2={LABEL_WIDTH + chartWidth}
            y2={rowCount * ROW_HEIGHT}
            stroke="#999"
            strokeWidth={0.5}
          />
          {ticks.map((mile) => {
            const x = mileToX(mile);
            return (
              <g key={mile}>
                <line
                  x1={x}
                  y1={rowCount * ROW_HEIGHT}
                  x2={x}
                  y2={rowCount * ROW_HEIGHT + 4}
                  stroke="#999"
                  strokeWidth={0.5}
                />
                <text
                  x={x}
                  y={rowCount * ROW_HEIGHT + 15}
                  textAnchor="middle"
                  className="strip-tick"
                >
                  {mile}
                </text>
              </g>
            );
          })}
        </g>

        {/* Hover cursor across all rows */}
        {hoverMile !== null && hoverMile >= 0 && hoverMile <= totalMiles && (
          <line
            x1={mileToX(hoverMile)}
            y1={0}
            x2={mileToX(hoverMile)}
            y2={rowCount * ROW_HEIGHT}
            stroke="#000"
            strokeWidth={1}
            strokeDasharray="3 2"
            pointerEvents="none"
          />
        )}
      </svg>
      <p className="strip-chart-legend">
        <span className="strip-legend-swatch strip-legend-tier0" />
        No coverage (tier 0)
        <span className="strip-legend-gap" />
        <span className="strip-legend-swatch strip-legend-unknown" />
        No data loaded (outside coverage footprint)
      </p>
    </div>
  );
}
