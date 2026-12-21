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

export interface LyricLineProgress {
  elapsedSec: number;
  lineDurationSec: number;
  progress: number;
}

/**
 * Compute normalized 0..1 progress within the currently active lyric line
 * so visual highlights glide smoothly with the music.
 */
export function getActiveLyricProgress(
  lines: LyricLine[],
  activeIdx: number,
  currentTimeSec: number,
  trackDurationSec?: number
): LyricLineProgress | null {
  if (activeIdx < 0 || activeIdx >= lines.length) return null;
  const start = lines[activeIdx].timeSec;
  const nextStart =
    activeIdx + 1 < lines.length
      ? lines[activeIdx + 1].timeSec
      : trackDurationSec && Number.isFinite(trackDurationSec) && trackDurationSec > start
      ? trackDurationSec
      : start + 5;
  const span = Math.max(0.6, Math.min(18, nextStart - start));
  const elapsedSec = Math.max(0, currentTimeSec - start);
  const progress = Math.min(1, Math.max(0, elapsedSec / span));
  return { elapsedSec, lineDurationSec: span, progress };
}

export interface InstrumentalGapInfo {
  kind: 'intro' | 'interlude';
  remainingSec: number;
  totalSec: number;
  progress: number;
  nextTimeSec: number;
}

/**
 * Detect instrumental intros or long breaks (>= 8s) so lyrics views can show
 * a subtle synchronized countdown cue before vocals enter.
 */
export function getInstrumentalGapInfo(
  lines: LyricLine[],
  currentTimeSec: number
): InstrumentalGapInfo | null {
  if (!lines.length) return null;
  const firstCue = lines[0].timeSec;
  if (currentTimeSec < firstCue && firstCue >= 2.5) {
    const totalSec = firstCue;
    const remainingSec = Math.max(0, firstCue - currentTimeSec);
    return {
      kind: 'intro',
      remainingSec,
      totalSec,
      progress: Math.min(1, Math.max(0, currentTimeSec / totalSec)),
      nextTimeSec: firstCue,
    };
  }

  const activeIdx = getActiveLyricIndex(lines, currentTimeSec);
  if (activeIdx >= 0 && activeIdx + 1 < lines.length) {
    const curStart = lines[activeIdx].timeSec;
    const nextStart = lines[activeIdx + 1].timeSec;
    const gap = nextStart - curStart;
    if (gap >= 8 && currentTimeSec - curStart >= 4.2) {
      const interludeStart = curStart + 4.2;
      const totalSec = Math.max(1, nextStart - interludeStart);
      const remainingSec = Math.max(0, nextStart - currentTimeSec);
      return {
        kind: 'interlude',
        remainingSec,
        totalSec,
        progress: Math.min(1, Math.max(0, (currentTimeSec - interludeStart) / totalSec)),
        nextTimeSec: nextStart,
      };
    }
  }
  return null;
}

