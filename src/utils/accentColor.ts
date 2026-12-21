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
