export interface TierColor {
  css: string;
  rgba: [number, number, number, number];
  lightness: number;
  chroma: number;
}

interface RampInput {
  hue: number;
  tiersPresent: number[];
}

// OKLCH -> OKLab -> linear sRGB -> sRGB, no external dependency.

export function oklchToOklab(L: number, C: number, h: number): [number, number, number] {
  const hRad = (h * Math.PI) / 180;
  return [L, C * Math.cos(hRad), C * Math.sin(hRad)];
}

function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

function linearToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function oklchToRgba(L: number, C: number, h: number): [number, number, number, number] {
  const [labL, labA, labB] = oklchToOklab(L, C, h);
  const [lr, lg, lb] = oklabToLinearSrgb(labL, labA, labB);
  return [
    Math.round(linearToSrgb(lr) * 255),
    Math.round(linearToSrgb(lg) * 255),
    Math.round(linearToSrgb(lb) * 255),
    255,
  ];
}

/**
 * Tier 0 excluded (not painted). C_START = 0.10 keeps tier 1 visually distinct
 * from the basemap at alpha 205.
 */
export function buildRamp(input: RampInput): Record<number, TierColor> {
  const tiers = input.tiersPresent.filter((t) => t > 0).sort((a, b) => a - b);
  const ramp: Record<number, TierColor> = {};
  const count = tiers.length;
  if (count === 0) return ramp;

  const L_START = 0.78;
  const L_END = 0.42;
  const C_START = 0.10;
  const C_END = 0.17;

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const lightness = L_START + (L_END - L_START) * t;
    const chroma = C_START + (C_END - C_START) * t;
    const [r, g, b, a] = oklchToRgba(lightness, chroma, input.hue);

    ramp[tiers[i]] = {
      css: `rgb(${r}, ${g}, ${b})`,
      rgba: [r, g, b, a],
      lightness,
      chroma,
    };
  }

  return ramp;
}
