import type { CoverageMeta } from '../coverage/meta';
import type { ProviderRamps } from '../coverage/rampCache';
import { pctAt, pctAtLeast } from '../scoring/objectives';
import type { ProviderScore } from '../scoring/types';

interface Props {
  scores: Record<string, ProviderScore>;
  meta: CoverageMeta;
  ramps: ProviderRamps;
  order: string[];
}

function fmtPct(n: number): string {
  return n.toFixed(1) + '%';
}

function fmtMiles(n: number): string {
  return n.toFixed(1);
}

const TIER_0_BG = '#2a2a2a';

// The scorecard is too narrow for the full FCC tier wording, and a bare tier number tells the
// reader nothing. The full label stays on the header's title attribute.
const TIER_SHORT: Record<number, string> = {
  5: '5G 35/3',
  4: '5G 7/1',
  3: 'LTE',
  2: '3G',
  1: 'Voice',
  0: 'None',
};

export function SummaryTable({ scores, meta, ramps, order }: Props) {
  const allTiers = [
    ...new Set([...meta.providers.flatMap((p) => p.tiersPresent), 0]),
  ].sort((a, b) => b - a);

  return (
    <div className="summary-table-wrap">
      <table className="summary-table">
        <caption className="summary-caption">
          Percent of route miles at each coverage tier, best first.
        </caption>
        <thead>
          <tr>
            <th>Provider</th>
            {allTiers.map((tier) => (
              <th key={tier} title={meta.tiers[String(tier)]}>
                {TIER_SHORT[tier] ?? `T${tier}`}
              </th>
            ))}
            <th title="Percent of route miles with any data service, 3G or better">Data</th>
            <th title="Percent of route miles with at least voice and text">Voice</th>
            <th title="Percent of route miles where no coverage data was available">Unknown</th>
            <th title="Longest continuous stretch with no coverage">Gap</th>
            <th title="Number of no-coverage gaps over 1 mile">Gaps &gt;1 mi</th>
          </tr>
        </thead>
        <tbody>
          {order.map((slug) => {
            const score = scores[slug];
            if (!score) return null;
            const providerMeta = meta.providers.find((p) => p.slug === slug);
            const displayName = providerMeta?.displayName ?? slug;
            const providerRamp = ramps[slug] ?? {};
            const unknownPct = score.sampleCount
              ? (100 * score.unknownCount) / score.sampleCount
              : 0;
            const gap = score.longestGap;

            return (
              <tr key={slug}>
                <td className="summary-provider">{displayName}</td>
                {allTiers.map((tier) => {
                  const isTier0 = tier === 0;
                  return (
                    <td
                      key={tier}
                      style={{
                        backgroundColor: isTier0 ? TIER_0_BG : providerRamp[tier]?.css,
                        color: isTier0 || (providerRamp[tier] && providerRamp[tier].lightness < 0.55)
                          ? '#fff'
                          : undefined,
                      }}
                    >
                      {fmtPct(pctAt(score, tier))}
                    </td>
                  );
                })}
                <td>{fmtPct(pctAtLeast(score, 2))}</td>
                <td>{fmtPct(pctAtLeast(score, 1))}</td>
                <td>{fmtPct(unknownPct)}</td>
                <td title={gap ? `mi ${fmtMiles(gap.startMile)} to ${fmtMiles(gap.endMile)}` : undefined}>
                  {gap ? (
                    <>
                      {fmtMiles(gap.lengthMiles)} mi
                      {gap.startPlace && gap.endPlace && (
                        <span className="gap-places">
                          {gap.startPlace} to {gap.endPlace}
                        </span>
                      )}
                    </>
                  ) : (
                    'none'
                  )}
                </td>
                <td>{score.gapsOverMile}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
