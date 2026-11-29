import { buildRamp } from './ramps';
import type { TierColor } from './ramps';
import type { CoverageMeta } from './meta';

export type ProviderRamps = Record<string, Record<number, TierColor>>;

/** One ramp per provider, keyed by slug, driven by the tiers the data actually contains. */
export function buildProviderRamps(meta: CoverageMeta): ProviderRamps {
  const ramps: ProviderRamps = {};
  for (const provider of meta.providers) {
    ramps[provider.slug] = buildRamp({
      hue: provider.hue,
      tiersPresent: provider.tiersPresent,
    });
  }
  return ramps;
}
