import type { LyricLine } from '../types/music';

/**
 * Normalize synced lyric lines so timestamps are finite, sorted, non-negative,
 * and never exceed the active track's duration (rescaling proportionally if a
 * mismatched LRC source reports cues past the end of the track).
 */
export function sanitizeLyricsForDuration(lines: LyricLine[], durationSec?: number): LyricLine[] {
  if (!lines.length) return [];

  const valid = lines
    .filter((l) => Number.isFinite(l.timeSec) && typeof l.text === 'string' && l.text.trim().length > 0)
    .map((l) => ({ timeSec: Math.max(0, l.timeSec), text: l.text }))
    .sort((a, b) => a.timeSec - b.timeSec);

  if (!valid.length || !durationSec || !Number.isFinite(durationSec) || durationSec <= 0) {
    return valid;
  }

  const maxCue = valid[valid.length - 1].timeSec;
  if (maxCue <= durationSec) {
    return valid;
  }

  const targetCeiling = Math.max(0, durationSec - 2);
  const scale = maxCue > 0 ? targetCeiling / maxCue : 1;

  let prev = -1;
  return valid.map((line) => {
    const scaled = Math.round(line.timeSec * scale);
    const clamped = Math.min(targetCeiling, Math.max(prev + 1, scaled));
    prev = clamped;
    return { ...line, timeSec: clamped };
  });
}

/**
 * Find the active lyric line index for the given playback position in seconds.
 * Returns -1 before the first timestamped line starts.
 */
export function getActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (!lines.length || currentTimeSec < lines[0].timeSec) {
    return -1;
  }

  let lo = 0;
  let hi = lines.length - 1;
  let answer = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeSec <= currentTimeSec) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return answer;
}
