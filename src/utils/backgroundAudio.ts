/**
 * Pure helpers & browser adapters for seamless Background Music Playback
 * on phones (iOS Safari, Android Chrome, installed PWA) and background browser tabs.
 */

export interface BackgroundVisibilityDecisionInput {
  isPlaying: boolean;
  pageHidden: boolean;
  hasExternalYouTube: boolean;
  backgroundPlaybackEnabled: boolean;
  lastUserPauseAtMs: number;
  lastHiddenAtMs: number;
  nowMs: number;
}

/**
 * Builds a tiny valid 0.5-second silent PCM WAV data URI (~8 KB) used strictly to keep
 * the mobile OS audio session & lock-screen Media Session alive across async track switches
 * or WebAudio synth playback while the phone screen is locked.
 */
export function buildSilentKeepAliveWavDataUri(): string {
  const sampleRate = 8000;
  const numSamples = 4000; // 0.5s at 8kHz mono PCM
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);
  // Remaining PCM bytes are 0 (pure digital silence)

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return `data:audio/wav;base64,${b64}`;
}

/**
 * Configures Safari/WebKit's Navigator AudioSession API ('playback') so iOS treats
 * Vesper as a foreground/lock-screen music player instead of suspending web audio on sleep.
 */
export function setNavigatorAudioSession(mode: 'playback' | 'auto'): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    audioSession?: { type?: string };
  };
  if (!nav.audioSession) return false;
  try {
    nav.audioSession.type = mode;
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects whether a YouTube embed pause event was triggered involuntarily by
 * the mobile OS/browser when backgrounding or locking the phone screen.
 */
export function isYouTubeBackgroundPause(
  input: BackgroundVisibilityDecisionInput
): boolean {
  if (!input.backgroundPlaybackEnabled) return false;
  if (!input.hasExternalYouTube || !input.pageHidden) return false;
  // User manually tapped pause recently -> respect explicit user pause
  if (
    input.lastUserPauseAtMs > 0 &&
    input.nowMs - input.lastUserPauseAtMs < 1500
  ) {
    return false;
  }
  // If we were actively playing when the page hid (or pause arrived right after hide), recover!
  return (
    input.isPlaying ||
    (input.lastHiddenAtMs > 0 && input.nowMs - input.lastHiddenAtMs <= 3500)
  );
}

export function computeTrackProgressAfterHiddenGap(
  lastTimeSec: number,
  elapsedHiddenMs: number,
  durationSec: number,
  playbackRate = 1
): { positionSec: number; finishedInBackground: boolean } {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const safeStart = Number.isFinite(lastTimeSec) ? Math.max(0, lastTimeSec) : 0;
  const deltaSec = Math.max(0, elapsedHiddenMs / 1000) * Math.max(0.5, Math.min(2, playbackRate));
  const nextPos = safeStart + deltaSec;
  if (safeDur > 0 && nextPos >= safeDur) {
    return { positionSec: safeDur, finishedInBackground: true };
  }
  return { positionSec: nextPos, finishedInBackground: false };
}
