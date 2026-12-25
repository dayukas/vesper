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
 * Attempts to sample a dominant cover color from an HTTPS or local image URL
 * (supporting both chromatic and monochrome silver/slate artwork).
 */
export async function sampleAmbientRgbFromImage(
  imageUrl?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const palette = await sampleAmbientPaletteFromImage(imageUrl, signal);
  if (palette) {
    return palette.primaryRgb;
  }
  const img = await loadReadableCoverImage(imageUrl, signal);
  if (!img) return null;
  const data = readCoverPixels(img, 20);
  if (!data) return null;
  const fallbackPalette = extractAmbientPaletteFromPixels(data);
  return fallbackPalette ? fallbackPalette.primaryRgb : null;
}

export interface AmbientCoverPalette {
  /** Primary rich cover color as "r, g, b" */
  primaryRgb: string;
  /** Distinct secondary cover color (or analogous depth tone) as "r, g, b" */
  secondaryRgb: string;
  /** Slightly brighter accent halo color for cover art shadow as "r, g, b" */
  glowRgb: string;
  /** True only when the artwork is effectively black & white / grayscale */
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
 * preserves the cover's genuine hue and avoids over-saturating muted tones while
 * keeping vibrant covers luminous and rich.
 */
export function harmonizeCoverTone(
  r: number,
  g: number,
  b: number,
  targetLightness: { min: number; max: number } = { min: 0.36, max: 0.54 },
  satLimits: { min: number; max: number } = { min: 0.2, max: 0.78 }
): string {
  const [h, s, l] = rgbToHsl(
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b))
  );
  const liftedS = s <= 0.22 ? s * 1.12 + 0.04 : s * 1.18;
  const clampedS = Math.max(satLimits.min, Math.min(satLimits.max, liftedS));
  const clampedL = Math.max(targetLightness.min, Math.min(targetLightness.max, l));
  const [outR, outG, outB] = hslToRgb(h, clampedS, clampedL);
  return `${outR}, ${outG}, ${outB}`;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function buildMonochromeGrayPalette(meanLum: number, coolShift: number): AmbientCoverPalette {
  const normLum = Math.max(0.14, Math.min(0.78, meanLum));
  const t = (normLum - 0.14) / (0.78 - 0.14);

  // Calibrate primary slate-silver, deeper charcoal secondary, and brighter silver halo
  const primaryMid = Math.round(108 + t * 44); // 108..152
  const secondaryMid = Math.round(62 + t * 34); // 62..96
  const glowMid = Math.round(156 + t * 46); // 156..202

  // Subtle cool/warm silver bias (kept strictly neutral within +-4 channels)
  const shift = Math.max(-4, Math.min(4, Math.round(coolShift)));
  const mkTone = (base: number) =>
    `${clampByte(base - Math.round(shift * 0.6))}, ${clampByte(base)}, ${clampByte(base + shift)}`;

  return {
    primaryRgb: mkTone(primaryMid),
    secondaryRgb: mkTone(secondaryMid),
    glowRgb: mkTone(glowMid),
    isMonochrome: true,
  };
}

/**
 * Extracts a rich primary + secondary + glow palette from raw RGBA image pixels.
 * Uses 36 hue buckets (10° resolution) with neighbor-cluster smoothing so warm amber,
 * copper, violet, dusty teal, muted sage, vivid neon, and grayscale/silver covers all
 * adapt faithfully without defaulting to red.
 */
export function extractAmbientPaletteFromPixels(
  data: Uint8ClampedArray | number[]
): AmbientCoverPalette | null {
  const BUCKETS = 36;
  const bucketWeight = new Float64Array(BUCKETS);
  const bucketR = new Float64Array(BUCKETS);
  const bucketG = new Float64Array(BUCKETS);
  const bucketB = new Float64Array(BUCKETS);
  let chromaticSamples = 0;
  let totalChromaticWeight = 0;
  let totalValid = 0;
  let lumSum = 0;
  let coolSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a < 180) continue;
    totalValid += 1;

    const [h, s, l] = rgbToHsl(r, g, b);
    lumSum += l;
    coolSum += b - r;

    if (l < 0.05 || l > 0.94) continue;
    // Accept muted earthy / steel-tinted hues down to s >= 0.08
    if (s < 0.08) continue;

    chromaticSamples += 1;
    const midtoneBias = Math.max(0.28, 1 - Math.abs(l - 0.48) * 1.35);
    const weight = (0.24 + Math.pow(s, 1.2) * 3.2) * midtoneBias;
    totalChromaticWeight += weight;

    const idx = Math.floor((((h % 360) + 360) % 360) / (360 / BUCKETS)) % BUCKETS;
    bucketWeight[idx] += weight;
    bucketR[idx] += r * weight;
    bucketG[idx] += g * weight;
    bucketB[idx] += b * weight;
  }

  if (totalValid === 0) return null;

  const meanLum = lumSum / totalValid;
  const meanCoolShift = coolSum / totalValid / 12;

  // Treat cover as monochrome/grayscale when chromatic presence is negligible (B&W / silver / charcoal covers)
  if (
    chromaticSamples === 0 ||
    chromaticSamples / totalValid < 0.055 ||
    totalChromaticWeight / totalValid < 0.032
  ) {
    return buildMonochromeGrayPalette(meanLum, meanCoolShift);
  }

  // Score each hue sector using smooth +-1 neighbor cluster weight so boundary hues stay pure
  let bestIdx = -1;
  let bestClusterScore = 0;
  for (let i = 0; i < BUCKETS; i++) {
    const prev = (i - 1 + BUCKETS) % BUCKETS;
    const next = (i + 1) % BUCKETS;
    const clusterScore =
      bucketWeight[prev] * 0.65 + bucketWeight[i] * 1.45 + bucketWeight[next] * 0.65;
    if (clusterScore > bestClusterScore && bucketWeight[i] > 0) {
      bestClusterScore = clusterScore;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) {
    return buildMonochromeGrayPalette(meanLum, meanCoolShift);
  }

  // Average RGB across the winning peak and its immediate neighbors for smooth hue fidelity
  let peakWeight = 0;
  let sumPR = 0;
  let sumPG = 0;
  let sumPB = 0;
  for (const offset of [-1, 0, 1]) {
    const idx = (bestIdx + offset + BUCKETS) % BUCKETS;
    const factor = offset === 0 ? 1 : 0.72;
    const w = bucketWeight[idx] * factor;
    if (w <= 0 || bucketWeight[idx] <= 0) continue;
    peakWeight += w;
    sumPR += (bucketR[idx] / bucketWeight[idx]) * w;
    sumPG += (bucketG[idx] / bucketWeight[idx]) * w;
    sumPB += (bucketB[idx] / bucketWeight[idx]) * w;
  }
  if (peakWeight <= 0) {
    return buildMonochromeGrayPalette(meanLum, meanCoolShift);
  }

  const pR = sumPR / peakWeight;
  const pG = sumPG / peakWeight;
  const pB = sumPB / peakWeight;
  const [pH, pS, pL] = rgbToHsl(pR, pG, pB);

  const primaryRgb = harmonizeCoverTone(
    pR,
    pG,
    pB,
    { min: 0.38, max: 0.56 },
    { min: 0.2, max: 0.82 }
  );
  const glowRgb = harmonizeCoverTone(
    pR,
    pG,
    pB,
    { min: 0.48, max: 0.68 },
    { min: 0.26, max: 0.88 }
  );

  // Look for a distinct secondary hue cluster at least 4 sectors (40°) away
  let secondIdx = -1;
  let secondScore = 0;
  const bestRawWeight = bucketWeight[bestIdx];
  for (let i = 0; i < BUCKETS; i++) {
    const dist = Math.min(Math.abs(i - bestIdx), BUCKETS - Math.abs(i - bestIdx));
    if (dist < 4 || bucketWeight[i] <= 0) continue;
    const contrastBoost = 1 + Math.min(dist, 12) * 0.045;
    const prev = (i - 1 + BUCKETS) % BUCKETS;
    const next = (i + 1) % BUCKETS;
    const clusterW = bucketWeight[prev] * 0.45 + bucketWeight[i] + bucketWeight[next] * 0.45;
    const score = clusterW * contrastBoost;
    if (score > secondScore) {
      secondScore = score;
      secondIdx = i;
    }
  }

  let secondaryRgb: string;
  if (secondIdx >= 0 && bucketWeight[secondIdx] >= bestRawWeight * 0.07) {
    const sW = bucketWeight[secondIdx];
    const sR = bucketR[secondIdx] / sW;
    const sG = bucketG[secondIdx] / sW;
    const sB = bucketB[secondIdx] / sW;
    secondaryRgb = harmonizeCoverTone(
      sR,
      sG,
      sB,
      { min: 0.32, max: 0.52 },
      { min: 0.2, max: 0.76 }
    );
  } else {
    // Analogous darker depth shift when artwork uses one dominant color family
    const [aR, aG, aB] = hslToRgb(
      pH + 34,
      Math.max(0.22, Math.min(0.68, pS * 0.96)),
      Math.max(0.28, Math.min(0.46, pL * 0.88))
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

export interface CoverControlsPalette {
  /** Base RGB triplet for active accents & glows inside cover-reactive views ("r, g, b") */
  accentRgb: string;
  /** Deeper RGB triplet for gradients & focus contrast ("r, g, b") */
  accentDeepRgb: string;
  /** Progress bar gradient ("linear-gradient(90deg, ...)") */
  barGradient: string;
  /** Play/Pause circular button rest gradient */
  playButtonBg: string;
  /** Play/Pause circular button hover gradient */
  playButtonHoverBg: string;
  /** Contrast-safe icon foreground ('#070709' or '#FCFCFC') for Play/Pause button */
  playButtonFg: '#070709' | '#FCFCFC';
}

export function parseRgbTriplet(rgbStr: string): [number, number, number] | null {
  if (!rgbStr || typeof rgbStr !== 'string') return null;
  const parts = rgbStr.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return [
    Math.max(0, Math.min(255, Math.round(parts[0]))),
    Math.max(0, Math.min(255, Math.round(parts[1]))),
    Math.max(0, Math.min(255, Math.round(parts[2]))),
  ];
}

export function getRelativeLuminanceFromRgb(r: number, g: number, b: number): number {
  const toLin = (c: number) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/**
 * Picks crisp dark obsidian (#070709) or ink white (#FCFCFC) based on WCAG contrast
 * against an arbitrary RGB background (~0.18 luminance crossover ensures >= 4.4:1 contrast).
 */
export function getContrastInkHexFromRgb(
  r: number,
  g: number,
  b: number
): '#070709' | '#FCFCFC' {
  return getRelativeLuminanceFromRgb(r, g, b) > 0.18 ? '#070709' : '#FCFCFC';
}

/**
 * Derives cover-matched bar and Play/Pause button gradients + contrast-safe icon ink
 * from an extracted AmbientCoverPalette—including sleek metallic platinum/silver tones
 * for monochrome/greyscale covers so they adapt seamlessly without falling back to crimson.
 */
export function deriveCoverControlsPalette(
  palette: AmbientCoverPalette | null | undefined
): CoverControlsPalette | null {
  if (!palette) return null;
  const primary = parseRgbTriplet(palette.primaryRgb);
  if (!primary) return null;
  const glow = parseRgbTriplet(palette.glowRgb) ?? primary;

  if (palette.isMonochrome) {
    // Preserve genuine neutral silver/graphite tones with crisp contrast against #070709
    const shiftTone = (rgb: [number, number, number], targetL: number): string => {
      const avg = (rgb[0] + rgb[1] + rgb[2]) / 3 || 128;
      const scale = (targetL * 255) / avg;
      return `${clampByte(rgb[0] * scale)}, ${clampByte(rgb[1] * scale)}, ${clampByte(rgb[2] * scale)}`;
    };
    const barStartRgb = shiftTone(primary, 0.52);
    const barEndRgb = shiftTone(glow, 0.84);
    const playTopRgb = shiftTone(glow, 0.9);
    const playBottomRgb = shiftTone(primary, 0.68);
    const playHoverTopRgb = shiftTone(glow, 0.96);

    const topParsed = parseRgbTriplet(playTopRgb) ?? glow;
    const bottomParsed = parseRgbTriplet(playBottomRgb) ?? primary;
    const midR = Math.round((topParsed[0] + bottomParsed[0]) / 2);
    const midG = Math.round((topParsed[1] + bottomParsed[1]) / 2);
    const midB = Math.round((topParsed[2] + bottomParsed[2]) / 2);

    return {
      accentRgb: barEndRgb,
      accentDeepRgb: barStartRgb,
      barGradient: `linear-gradient(90deg, rgb(${barStartRgb}), rgb(${barEndRgb}))`,
      playButtonBg: `linear-gradient(145deg, rgb(${playTopRgb}), rgb(${playBottomRgb}))`,
      playButtonHoverBg: `linear-gradient(145deg, rgb(${playHoverTopRgb}), rgb(${playTopRgb}))`,
      playButtonFg: getContrastInkHexFromRgb(midR, midG, midB),
    };
  }

  const barStartRgb = harmonizeCoverTone(
    primary[0],
    primary[1],
    primary[2],
    { min: 0.44, max: 0.56 },
    { min: 0.28, max: 0.84 }
  );
  const barEndRgb = harmonizeCoverTone(
    glow[0],
    glow[1],
    glow[2],
    { min: 0.56, max: 0.7 },
    { min: 0.34, max: 0.9 }
  );
  const playTopRgb = harmonizeCoverTone(
    glow[0],
    glow[1],
    glow[2],
    { min: 0.52, max: 0.66 },
    { min: 0.32, max: 0.84 }
  );
  const playBottomRgb = harmonizeCoverTone(
    primary[0],
    primary[1],
    primary[2],
    { min: 0.38, max: 0.52 },
    { min: 0.28, max: 0.8 }
  );
  const playHoverTopRgb = harmonizeCoverTone(
    glow[0],
    glow[1],
    glow[2],
    { min: 0.6, max: 0.74 },
    { min: 0.36, max: 0.9 }
  );

  const topParsed = parseRgbTriplet(playTopRgb) ?? glow;
  const bottomParsed = parseRgbTriplet(playBottomRgb) ?? primary;
  const midR = Math.round((topParsed[0] + bottomParsed[0]) / 2);
  const midG = Math.round((topParsed[1] + bottomParsed[1]) / 2);
  const midB = Math.round((topParsed[2] + bottomParsed[2]) / 2);

  return {
    accentRgb: barEndRgb,
    accentDeepRgb: barStartRgb,
    barGradient: `linear-gradient(90deg, rgb(${barStartRgb}), rgb(${barEndRgb}))`,
    playButtonBg: `linear-gradient(145deg, rgb(${playTopRgb}), rgb(${playBottomRgb}))`,
    playButtonHoverBg: `linear-gradient(145deg, rgb(${playHoverTopRgb}), rgb(${playTopRgb}))`,
    playButtonFg: getContrastInkHexFromRgb(midR, midG, midB),
  };
}


