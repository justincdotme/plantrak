import type { Objective, ProviderScore } from './types';

export const OBJECTIVES: Objective[] = ['min_no_coverage', 'max_5g', 'max_voice'];

export const OBJECTIVE_LABELS: Record<Objective, string> = {
  min_no_coverage: 'Fewest dead miles',
  max_5g: 'Most 5G',
  max_voice: 'Most voice coverage',
};

export function milesAt(score: ProviderScore, tier: number): number {
  if (!score.sampleCount) return 0;
  return (score.totalMiles * (score.tierCounts[tier] ?? 0)) / score.sampleCount;
}

export function milesAtLeast(score: ProviderScore, tier: number): number {
  if (!score.sampleCount) return 0;
  const count = Object.entries(score.tierCounts)
    .filter(([t]) => Number(t) >= tier)
    .reduce((sum, [, c]) => sum + c, 0);
  return (score.totalMiles * count) / score.sampleCount;
}

export function unknownMiles(score: ProviderScore): number {
  if (!score.sampleCount) return 0;
  return (score.totalMiles * score.unknownCount) / score.sampleCount;
}

export function pctAt(score: ProviderScore, tier: number): number {
  if (!score.sampleCount) return 0;
  return (100 * (score.tierCounts[tier] ?? 0)) / score.sampleCount;
}

export function pctAtLeast(score: ProviderScore, tier: number): number {
  if (!score.totalMiles) return 0;
  return (100 * milesAtLeast(score, tier)) / score.totalMiles;
}

/** Mirrors pipeline/coverage_pipeline/scoring.py rank(); keep the two in step. */
function sortKey(score: ProviderScore, objective: Objective): number[] {
  if (objective === 'max_5g') return [-milesAtLeast(score, 4), milesAt(score, 0)];
  if (objective === 'max_voice') return [-milesAtLeast(score, 1), milesAt(score, 0)];
  return [
    milesAt(score, 0),
    milesAtLeast(score, 0) - milesAtLeast(score, 2),
    -milesAtLeast(score, 3),
  ];
}

export function rank(
  scores: Record<string, ProviderScore>,
  objective: Objective = 'min_no_coverage',
): string[] {
  if (!OBJECTIVES.includes(objective)) {
    throw new Error(`unknown objective ${objective}`);
  }
  return Object.entries(scores)
    .sort(([slugA, a], [slugB, b]) => {
      const ka = sortKey(a, objective);
      const kb = sortKey(b, objective);
      for (let i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i]) return ka[i] - kb[i];
      }
      return slugA.localeCompare(slugB);
    })
    .map(([slug]) => slug);
}
