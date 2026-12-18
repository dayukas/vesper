import type { LyricLine } from '../types/music';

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
