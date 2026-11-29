import providersJson from '@config/providers.json';

export interface Provider {
  slug: string;
  displayName: string;
  providerId: number;
  hue: number;
  dataDir: string;
}

export interface Mvno {
  slug: string;
  displayName: string;
  host: string;
}

export interface ProvidersConfig {
  asOfLabel: string;
  providers: Provider[];
  mvnos: Mvno[];
  palette: number[];
}

const config: ProvidersConfig = providersJson as ProvidersConfig;

export const providers: Provider[] = config.providers;
export const mvnos: Mvno[] = config.mvnos;
export const palette: number[] = config.palette;
export const asOfLabel: string = config.asOfLabel;

export function resolveHost(mvnoSlug: string): Provider | undefined {
  const mvno = mvnos.find((m) => m.slug === mvnoSlug);
  if (!mvno) return undefined;
  return providers.find((p) => p.slug === mvno.host);
}
