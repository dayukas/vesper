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

const AMBIENT_PALETTE_CACHE_MAX = 80;
const ambientPaletteCache = new Map<string, AmbientCoverPalette>();

function setCachedPalette(url: string, palette: AmbientCoverPalette): void {
  if (ambientPaletteCache.has(url)) {
    ambientPaletteCache.delete(url);
  } else if (ambientPaletteCache.size >= AMBIENT_PALETTE_CACHE_MAX) {
    const oldestKey = ambientPaletteCache.keys().next().value;
    if (oldestKey !== undefined) ambientPaletteCache.delete(oldestKey);
  }
  ambientPaletteCache.set(url, palette);
}

/**
 * Returns an already-sampled cover palette immediately for zero-flash track switching.
 */
export function getCachedAmbientPalette(imageUrl?: string): AmbientCoverPalette | null {
  if (!imageUrl) return null;
  return ambientPaletteCache.get(imageUrl) ?? null;
}

/**
 * Loads an image safely into an offscreen canvas-readable HTMLImageElement,
 * trying Vesper's same-origin proxy first and falling back to direct CORS load
 * for desktop/static builds where the proxy endpoint may be unreachable.
 */
function loadReadableCoverImage(
  imageUrl: string,
  signal?: AbortSignal
): Promise<HTMLImageElement | null> {
  const isRemoteHttps = /^https:\/\//i.test(imageUrl);
  const isLocalSafe =
    imageUrl.startsWith('/api/artwork/proxy?') ||
    imageUrl.startsWith('blob:') ||
    imageUrl.startsWith('data:');
  if (!isRemoteHttps && !isLocalSafe) {
    return Promise.resolve(null);
  }

  const candidates: Array<{ src: string; crossOrigin?: 'anonymous' | 'use-credentials' }> =
    isRemoteHttps
      ? [
          { src: buildArtworkProxyUrl(imageUrl) },
          { src: imageUrl, crossOrigin: 'anonymous' },
        ]
      : [{ src: imageUrl }];

  return new Promise((resolve) => {
    let settled = false;
    let index = 0;

    const finish = (img: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(img);
    };

    if (signal) {
      if (signal.aborted) {
        finish(null);
        return;
      }
      signal.addEventListener('abort', () => finish(null), { once: true });
    }

    const tryNext = () => {
      if (settled) return;
      if (index >= candidates.length) {
        finish(null);
        return;
      }
      const attempt = candidates[index++];
      if (!attempt.src) {
        tryNext();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      if (attempt.crossOrigin) {
        img.crossOrigin = attempt.crossOrigin;
      }
      img.onload = () => {
        img.onload = null;
        img.onerror = null;
        if (settled) return;
        finish(img);
      };
      img.onerror = () => {
        img.onload = null;
        img.onerror = null;
        tryNext();
      };
      img.src = attempt.src;
    };

    tryNext();
  });
}

function readCoverPixels(img: HTMLImageElement, size = 32): Uint8ClampedArray | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
}

/**
 * Attempts to sample an average vibrant color from an HTTPS or local image URL.
 * Uses Vesper's same-origin proxy first with automatic direct CORS fallback.
 */
export async function sampleAmbientRgbFromImage(
  imageUrl?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const palette = await sampleAmbientPaletteFromImage(imageUrl, signal);
  if (palette && !palette.isMonochrome) {
    return palette.primaryRgb;
  }
  const img = await loadReadableCoverImage(imageUrl, signal);
  if (!img) return null;
  const data = readCoverPixels(img, 20);
  if (!data) return null;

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

  if (weightTotal <= 0) return null;
  return clampAmbientRgb(sumR / weightTotal, sumG / weightTotal, sumB / weightTotal);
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
  const hn = (((h % 360) + 360) % 360) / 360;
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
 * preserves the cover's genuine hue while preventing garish neon or muddy brown washes.
 */
export function harmonizeCoverTone(
  r: number,
  g: number,
  b: number,
  targetLightness: { min: number; max: number } = { min: 0.36, max: 0.54 },
  satLimits: { min: number; max: number } = { min: 0.26, max: 0.74 }
): string {
  const [h, s, l] = rgbToHsl(
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b))
  );
  const clampedS = Math.max(satLimits.min, Math.min(satLimits.max, s * 1.18));
  const clampedL = Math.max(targetLightness.min, Math.min(targetLightness.max, l));
  const [outR, outG, outB] = hslToRgb(h, clampedS, clampedL);
  return `${outR}, ${outG}, ${outB}`;
}

/**
 * Extracts a rich primary + secondary + glow palette from raw RGBA image pixels.
 * Uses 18 hue buckets (20° resolution) weighted by saturation & mid-tone luminance so
 * warm amber, copper, violet, dusty teal, muted sage, and vivid covers keep their exact hues.
 */
export function extractAmbientPaletteFromPixels(
  data: Uint8ClampedArray | number[]
): AmbientCoverPalette | null {
  const BUCKETS = 18;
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
    if (l < 0.06 || l > 0.92) continue;
    // Accept muted earthy hues down to s >= 0.11 (e.g. terracotta, olive, dusty slate)
    if (s < 0.11) continue;

    chromaticSamples += 1;
    const midtoneBias = Math.max(0.24, 1 - Math.abs(l - 0.5) * 1.45);
    const weight = (0.28 + Math.pow(s, 1.15) * 3.1) * midtoneBias;
    const idx = Math.floor((((h % 360) + 360) % 360) / (360 / BUCKETS)) % BUCKETS;
    bucketWeight[idx] += weight;
    bucketR[idx] += r * weight;
    bucketG[idx] += g * weight;
    bucketB[idx] += b * weight;
  }

  if (totalValid === 0) return null;

  // Treat cover as monochrome only when almost no chromatic pixels exist
  if (chromaticSamples === 0 || chromaticSamples / totalValid < 0.03) {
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

  const primaryRgb = harmonizeCoverTone(pR, pG, pB, { min: 0.4, max: 0.56 }, { min: 0.3, max: 0.78 });
  const glowRgb = harmonizeCoverTone(pR, pG, pB, { min: 0.5, max: 0.66 }, { min: 0.36, max: 0.84 });

  // Look for a distinct secondary hue bucket at least 2 sectors (40°) away
  let secondIdx = -1;
  let secondWeight = 0;
  for (let i = 0; i < BUCKETS; i++) {
    const dist = Math.min(Math.abs(i - bestIdx), BUCKETS - Math.abs(i - bestIdx));
    if (dist < 2) continue;
    // Give slightly more credit to complementary/contrasting hues (e.g. violet next to amber)
    const contrastBoost = 1 + Math.min(dist, 6) * 0.08;
    const score = bucketWeight[i] * contrastBoost;
    if (score > secondWeight) {
      secondWeight = score;
      secondIdx = i;
    }
  }

  let secondaryRgb: string;
  if (secondIdx >= 0 && bucketWeight[secondIdx] >= bestWeight * 0.08) {
    const sW = bucketWeight[secondIdx];
    const sR = bucketR[secondIdx] / sW;
    const sG = bucketG[secondIdx] / sW;
    const sB = bucketB[secondIdx] / sW;
    secondaryRgb = harmonizeCoverTone(sR, sG, sB, { min: 0.34, max: 0.52 }, { min: 0.28, max: 0.72 });
  } else {
    // Analogous darker depth shift when artwork uses one dominant color family
    const [aR, aG, aB] = hslToRgb(
      pH + 38,
      Math.max(0.28, Math.min(0.64, pS * 0.95)),
      Math.max(0.3, Math.min(0.46, pL * 0.88))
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
 * Samples a dual-tone cover palette from an HTTPS or local artwork URL via Vesper's same-origin
 * proxy with automatic direct CORS fallback and LRU caching for instant replay.
 */
export async function sampleAmbientPaletteFromImage(
  imageUrl?: string,
  signal?: AbortSignal
): Promise<AmbientCoverPalette | null> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const cached = ambientPaletteCache.get(imageUrl);
  if (cached) return cached;

  const img = await loadReadableCoverImage(imageUrl, signal);
  if (!img || signal?.aborted) return null;
  const data = readCoverPixels(img, 36);
  if (!data) return null;
  const palette = extractAmbientPaletteFromPixels(data);
  if (palette) {
    setCachedPalette(imageUrl, palette);
  }
  return palette;
}
