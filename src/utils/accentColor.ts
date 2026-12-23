import type { ArtworkVariant } from '../types/music';
import { buildArtworkProxyUrl } from './artworkCandidates';

const DEFAULT_AMBIENT_RGB = '208, 24, 64'; // Vesper crimson

function parseHexToRgb(hex: string): [number, number, number] | null {
  if (!hex || typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

/**
 * Normalizes an RGB triplet so the ambient glow stays rich yet muted over obsidian black.
 * Prevents washed-out white or pitch-black glows.
 */
export function clampAmbientRgb(r: number, g: number, b: number): string {
  const safeR = Number.isFinite(r) ? Math.max(0, Math.min(255, r)) : 208;
  const safeG = Number.isFinite(g) ? Math.max(0, Math.min(255, g)) : 24;
  const safeB = Number.isFinite(b) ? Math.max(0, Math.min(255, b)) : 64;

  const max = Math.max(safeR, safeG, safeB);
  const min = Math.min(safeR, safeG, safeB);
  const delta = max - min;

  // If nearly grayscale, fall back to Vesper crimson so the canvas still feels warm and alive
  if (delta < 18 || max < 30) {
    return DEFAULT_AMBIENT_RGB;
  }

  // Scale peak brightness into a tasteful mid-high range (150..215)
  const targetPeak = Math.max(150, Math.min(215, max));
  const scale = max > 0 ? targetPeak / max : 1;

  // Blend slightly toward the peak to keep saturation elegant
  const outR = Math.round(Math.min(235, safeR * scale));
  const outG = Math.round(Math.min(235, safeG * scale));
  const outB = Math.round(Math.min(235, safeB * scale));
  return `${outR}, ${outG}, ${outB}`;
}

/**
 * Fast, CORS-safe RGB accent derived deterministically from a track's artwork palette.
 */
export function getAmbientRgbFromArtwork(artwork?: ArtworkVariant | null): string {
  if (!artwork?.palette) return DEFAULT_AMBIENT_RGB;
  // Prefer palette[1] (primary accent) then palette[2] (highlight) then palette[0]
  const candidates = [artwork.palette[1], artwork.palette[2], artwork.palette[0]];
  for (const hex of candidates) {
    const rgb = parseHexToRgb(hex);
    if (!rgb) continue;
    const clamped = clampAmbientRgb(rgb[0], rgb[1], rgb[2]);
    if (clamped !== DEFAULT_AMBIENT_RGB || hex.toLowerCase() === '#d01840') {
      return clamped;
    }
  }
  return DEFAULT_AMBIENT_RGB;
}

/**
 * Attempts to sample an average vibrant color from an HTTPS or local image URL.
 * Uses Vesper's same-origin proxy for external URLs so canvas pixel extraction never hits CORS tainting.
 */
export async function sampleAmbientRgbFromImage(
  imageUrl?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const isRemoteHttps = imageUrl.startsWith('https://');
  const isLocalSafe = imageUrl.startsWith('/api/artwork/proxy?') || imageUrl.startsWith('blob:') || imageUrl.startsWith('data:');
  if (!isRemoteHttps && !isLocalSafe) {
    return null;
  }
  const resolvedSrc = isRemoteHttps ? buildArtworkProxyUrl(imageUrl) : imageUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    const finish = (val: string | null) => {
      img.onload = null;
      img.onerror = null;
      resolve(val);
    };

    if (signal) {
      if (signal.aborted) {
        finish(null);
        return;
      }
      signal.addEventListener('abort', () => finish(null), { once: true });
    }

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 18;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let weightTotal = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max > 0 ? (max - min) / max : 0;
          if (max < 35 || min > 230) continue;
          const w = 0.25 + sat * 2.5;
          sumR += r * w;
          sumG += g * w;
          sumB += b * w;
          weightTotal += w;
        }

        if (weightTotal <= 0) {
          finish(null);
          return;
        }
        finish(clampAmbientRgb(sumR / weightTotal, sumG / weightTotal, sumB / weightTotal));
      } catch {
        finish(null);
      }
    };

    img.onerror = () => finish(null);
    img.src = resolvedSrc;
  });
}

export interface AmbientCoverPalette {
  /** Primary rich cover color as "r, g, b" */
  primaryRgb: string;
  /** Distinct secondary cover color (or analogous depth tone) as "r, g, b" */
  secondaryRgb: string;
  /** Slightly brighter accent halo color for cover art shadow as "r, g, b" */
  glowRgb: string;
  /** True only when the artwork is effectively black & white */
  isMonochrome: boolean;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

/**
 * Shapes an extracted cover color into Vesper's dark, velvety obsidian aesthetic:
 * preserves the cover's genuine hue while preventing garish neon or muddy white washes.
 */
export function harmonizeCoverTone(
  r: number,
  g: number,
  b: number,
  targetLightness: { min: number; max: number } = { min: 0.34, max: 0.5 },
  satLimits: { min: number; max: number } = { min: 0.24, max: 0.68 }
): string {
  const [h, s, l] = rgbToHsl(
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b))
  );
  const clampedS = Math.max(satLimits.min, Math.min(satLimits.max, s * 1.12));
  const clampedL = Math.max(targetLightness.min, Math.min(targetLightness.max, l));
  const [outR, outG, outB] = hslToRgb(h, clampedS, clampedL);
  return `${outR}, ${outG}, ${outB}`;
}

/**
 * Extracts a rich primary + secondary + glow palette from raw RGBA image pixels.
 * Uses 12 hue buckets weighted by saturation & mid-tone luminance so earthy terracotta,
 * muted sage, dusty blues, and vivid pop covers all retain their true character.
 */
export function extractAmbientPaletteFromPixels(
  data: Uint8ClampedArray | number[]
): AmbientCoverPalette | null {
  const BUCKETS = 12;
  const bucketWeight = new Float64Array(BUCKETS);
  const bucketR = new Float64Array(BUCKETS);
  const bucketG = new Float64Array(BUCKETS);
  const bucketB = new Float64Array(BUCKETS);
  let chromaticSamples = 0;
  let totalValid = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a < 180) continue;
    totalValid += 1;

    const [h, s, l] = rgbToHsl(r, g, b);
    if (l < 0.08 || l > 0.92) continue;
    // Accept muted earthy hues down to s >= 0.11 (e.g. terracotta, olive, dusty slate)
    if (s < 0.11) continue;

    chromaticSamples += 1;
    const midtoneBias = Math.max(0.2, 1 - Math.abs(l - 0.48) * 1.5);
    const weight = (0.3 + s * 2.6) * midtoneBias;
    const idx = Math.floor(((h % 360) + 360) % 360 / (360 / BUCKETS)) % BUCKETS;
    bucketWeight[idx] += weight;
    bucketR[idx] += r * weight;
    bucketG[idx] += g * weight;
    bucketB[idx] += b * weight;
  }

  if (totalValid === 0) return null;

  // Treat cover as monochrome only when almost no chromatic pixels exist
  if (chromaticSamples === 0 || chromaticSamples / totalValid < 0.05) {
    return {
      primaryRgb: DEFAULT_AMBIENT_RGB,
      secondaryRgb: '122, 22, 48',
      glowRgb: '240, 96, 120',
      isMonochrome: true,
    };
  }

  let bestIdx = -1;
  let bestWeight = 0;
  for (let i = 0; i < BUCKETS; i++) {
    if (bucketWeight[i] > bestWeight) {
      bestWeight = bucketWeight[i];
      bestIdx = i;
    }
  }
  if (bestIdx < 0 || bestWeight <= 0) return null;

  const pR = bucketR[bestIdx] / bestWeight;
  const pG = bucketG[bestIdx] / bestWeight;
  const pB = bucketB[bestIdx] / bestWeight;
  const [pH, pS, pL] = rgbToHsl(pR, pG, pB);

  const primaryRgb = harmonizeCoverTone(pR, pG, pB, { min: 0.36, max: 0.52 }, { min: 0.26, max: 0.7 });
  const glowRgb = harmonizeCoverTone(pR, pG, pB, { min: 0.46, max: 0.62 }, { min: 0.32, max: 0.76 });

  // Look for a strong secondary hue bucket at least 2 sectors (60°) away
  let secondIdx = -1;
  let secondWeight = 0;
  for (let i = 0; i < BUCKETS; i++) {
    const dist = Math.min(Math.abs(i - bestIdx), BUCKETS - Math.abs(i - bestIdx));
    if (dist < 2) continue;
    if (bucketWeight[i] > secondWeight) {
      secondWeight = bucketWeight[i];
      secondIdx = i;
    }
  }

  let secondaryRgb: string;
  if (secondIdx >= 0 && secondWeight >= bestWeight * 0.14) {
    const sR = bucketR[secondIdx] / secondWeight;
    const sG = bucketG[secondIdx] / secondWeight;
    const sB = bucketB[secondIdx] / secondWeight;
    secondaryRgb = harmonizeCoverTone(sR, sG, sB, { min: 0.28, max: 0.44 }, { min: 0.2, max: 0.58 });
  } else {
    // Analogous darker depth shift when artwork uses one dominant color family
    const [aR, aG, aB] = hslToRgb(
      pH + 34,
      Math.max(0.22, Math.min(0.56, pS * 0.9)),
      Math.max(0.24, Math.min(0.38, pL * 0.78))
    );
    secondaryRgb = `${aR}, ${aG}, ${aB}`;
  }

  return {
    primaryRgb,
    secondaryRgb,
    glowRgb,
    isMonochrome: false,
  };
}

/**
 * Samples a dual-tone cover palette from an HTTPS or local artwork URL via Vesper's same-origin proxy.
 */
export async function sampleAmbientPaletteFromImage(
  imageUrl?: string,
  signal?: AbortSignal
): Promise<AmbientCoverPalette | null> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const isRemoteHttps = imageUrl.startsWith('https://');
  const isLocalSafe =
    imageUrl.startsWith('/api/artwork/proxy?') ||
    imageUrl.startsWith('blob:') ||
    imageUrl.startsWith('data:');
  if (!isRemoteHttps && !isLocalSafe) {
    return null;
  }
  const resolvedSrc = isRemoteHttps ? buildArtworkProxyUrl(imageUrl) : imageUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    const finish = (val: AmbientCoverPalette | null) => {
      img.onload = null;
      img.onerror = null;
      resolve(val);
    };

    if (signal) {
      if (signal.aborted) {
        finish(null);
        return;
      }
      signal.addEventListener('abort', () => finish(null), { once: true });
    }

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 32;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        finish(extractAmbientPaletteFromPixels(data));
      } catch {
        finish(null);
      }
    };

    img.onerror = () => finish(null);
    img.src = resolvedSrc;
  });
}
