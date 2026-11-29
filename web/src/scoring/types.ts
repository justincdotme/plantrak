export interface Sample {
  lon: number;
  lat: number;
  mile: number;
}

export interface Gap {
  startMile: number;
  endMile: number;
  sampleCount: number;
  lengthMiles: number;
  startPlace?: string;
  endPlace?: string;
}

/** A tier of null means no coverage data is loaded at that sample, which is not the same as tier 0. */
export type TierSeries = (number | null)[];

export interface ProviderScore {
  provider: string;
  totalMiles: number;
  sampleCount: number;
  unknownCount: number;
  tierCounts: Record<number, number>;
  series: TierSeries;
  gaps: Gap[];
  longestGap: Gap | null;
  gapsOverMile: number;
}

export type Objective = 'min_no_coverage' | 'max_5g' | 'max_voice';
