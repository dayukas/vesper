/**
 * Decoupled controller for the official YouTube IFrame Player API.
 * Keeps playback, seeking, volume, and lifecycle events cleanly behind src/services/
 * so the mini-player dock and bottom PlayerBar stay perfectly synchronized.
 */

import { buildYouTubeEmbedUrl, buildYouTubePlayerVars } from '../utils/miniPlayer';

export interface YTPlayerInstance {
  loadVideoById(options: { videoId: string; startSeconds?: number } | string): void;
  cueVideoById(options: { videoId: string; startSeconds?: number } | string): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  setVolume(volume0to100: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate?(suggestedRate: number): void;
  getPlaybackRate?(): number;
  getIframe?(): HTMLIFrameElement;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiLoadPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser window.'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      apiLoadPromise = null;
      reject(new Error('Timed out loading YouTube IFrame Player API.'));
    }, 12000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof prevCallback === 'function') prevCallback();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        apiLoadPromise = null;
        reject(new Error('YouTube IFrame API failed to initialize.'));
      }
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        apiLoadPromise = null;
        reject(new Error('Failed to load YouTube IFrame script.'));
      };
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

export function getYouTubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID.';
    case 5:
      return 'YouTube HTML5 playback error.';
    case 100:
      return 'This YouTube track was removed or is private.';
    case 101:
    case 150:
    case 152:
    case 153:
      return 'Owner disabled embedded playback for this video — switching source.';
    default:
      return 'YouTube playback unavailable for this track.';
  }
}

export interface YouTubePlayerCallbacks {
  onStateChange?: (state: 'playing' | 'paused' | 'ended' | 'buffering') => void;
  onError?: (code: number, message: string) => void;
  onDuration?: (durationSec: number) => void;
}

class VesperYouTubeController {
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private pendingVideoId: string | null = null;
  private pendingStartSec = 0;
  private pendingAutoPlay = false;
  private volume = 72;
  private muted = false;
  private playbackRate = 1;
  private callbacks: YouTubePlayerCallbacks = {};
  private activeVideoId: string | null = null;
  private seekHoldTargetSec: number | null = null;
  private seekHoldUntilMs = 0;
  private pendingLoadTimer: number | null = null;
  private lastLoadVideoAtMs = 0;

  private clearPendingLoadTimer() {
    if (this.pendingLoadTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.pendingLoadTimer);
      this.pendingLoadTimer = null;
    }
  }

  public setCallbacks(callbacks: YouTubePlayerCallbacks) {
    this.callbacks = callbacks;
  }

  public async mount(
    container: HTMLElement,
    initial?: { videoId?: string; startSec?: number; autoPlay?: boolean }
  ): Promise<void> {
    if (this.player) return;
    if (initial?.videoId) {
      this.pendingVideoId = initial.videoId;
      this.pendingStartSec = Number.isFinite(initial.startSec) ? Math.max(0, initial.startSec || 0) : 0;
      this.pendingAutoPlay = Boolean(initial.autoPlay);
    }
    const YT = await loadYouTubeIframeApi();
    if (this.player) return;

    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
    let targetEl: HTMLElement = container;

    // Pre-create the iframe with referrerpolicy & autoplay permissions BEFORE setting src
    // so the very first /embed request carries the headers YouTube requires (prevents Error 153).
    if (this.pendingVideoId) {
      const iframe = document.createElement('iframe');
      iframe.id = `vesper-yt-iframe-${Date.now()}`;
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.border = '0';
      iframe.setAttribute('title', 'YouTube audio player');
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
      iframe.setAttribute('allowfullscreen', '');
      iframe.src = buildYouTubeEmbedUrl(
        this.pendingVideoId,
        this.pendingAutoPlay,
        currentOrigin,
        this.pendingStartSec
      );
      container.replaceChildren(iframe);
      targetEl = iframe;
      this.activeVideoId = this.pendingVideoId;
    }

    const usedPrecreatedIframe = targetEl.tagName === 'IFRAME';

    this.player = new YT.Player(targetEl, {
      ...(usedPrecreatedIframe
        ? {}
        : {
            width: '100%',
            height: '100%',
            videoId: this.pendingVideoId || undefined,
            playerVars: buildYouTubePlayerVars(this.pendingAutoPlay, currentOrigin),
          }),
      events: {
        onReady: (ev) => {
          this.ready = true;
          try {
            const iframe = ev.target.getIframe?.();
            if (iframe) {
              iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
              iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
            }
          } catch {
            // Ignore cross-origin iframe attribute errors
          }
          ev.target.setVolume(this.volume);
          if (this.muted) ev.target.mute();
          else ev.target.unMute();
          try {
            ev.target.setPlaybackRate?.(this.playbackRate);
          } catch {
            // Ignore unsupported playback rates
          }
          if (this.pendingVideoId) {
            const alreadyBootedSame =
              usedPrecreatedIframe && this.activeVideoId === this.pendingVideoId;
            this.activeVideoId = this.pendingVideoId;
            if (alreadyBootedSame) {
              if (this.pendingAutoPlay) {
                ev.target.playVideo();
              }
            } else if (this.pendingAutoPlay) {
              ev.target.loadVideoById({
                videoId: this.pendingVideoId,
                startSeconds: Math.max(0, this.pendingStartSec),
              });
            } else {
              ev.target.cueVideoById({
                videoId: this.pendingVideoId,
                startSeconds: Math.max(0, this.pendingStartSec),
              });
            }
          }
        },
        onStateChange: (ev) => {
          const state = ev.data;
          if (state === YT.PlayerState.PLAYING) {
            const dur = ev.target.getDuration();
            if (Number.isFinite(dur) && dur > 0) {
              this.callbacks.onDuration?.(Math.round(dur));
            }
            try {
              ev.target.setPlaybackRate?.(this.playbackRate);
            } catch {
              // Ignore unsupported playback rates
            }
            this.callbacks.onStateChange?.('playing');
          } else if (state === YT.PlayerState.PAUSED) {
            this.callbacks.onStateChange?.('paused');
          } else if (state === YT.PlayerState.ENDED) {
            this.callbacks.onStateChange?.('ended');
          } else if (state === YT.PlayerState.BUFFERING) {
            this.callbacks.onStateChange?.('buffering');
          }
        },
        onError: (ev) => {
          this.callbacks.onError?.(ev.data, getYouTubeErrorMessage(ev.data));
        },
      },
    });
  }

  public destroy() {
    this.clearPendingLoadTimer();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore teardown issues
      }
      this.player = null;
    }
    this.ready = false;
    this.activeVideoId = null;
    this.seekHoldTargetSec = null;
    this.seekHoldUntilMs = 0;
  }

  public cue(videoId: string, startSec = 0) {
    this.clearPendingLoadTimer();
    const safeStart = Number.isFinite(startSec) ? Math.max(0, startSec) : 0;
    this.pendingVideoId = videoId;
    this.pendingStartSec = safeStart;
    this.pendingAutoPlay = false;
    this.seekHoldTargetSec = safeStart > 0 ? safeStart : null;
    this.seekHoldUntilMs = safeStart > 0 ? Date.now() + 1200 : 0;

    if (!this.player || !this.ready) return;
    if (this.activeVideoId === videoId) {
      if (safeStart > 0) {
        try {
          this.player.seekTo(safeStart, true);
        } catch {
          // Ignore seek before metadata
        }
      }
      return;
    }
    this.activeVideoId = videoId;
    try {
      this.player.cueVideoById({ videoId, startSeconds: safeStart });
    } catch {
      // Ignore cue errors if iframe is initializing
    }
  }

  public loadAndPlay(videoId: string, startSec = 0) {
    this.clearPendingLoadTimer();
    const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
    this.pendingVideoId = videoId;
    this.pendingStartSec = safeStart;
    this.pendingAutoPlay = true;
    this.seekHoldTargetSec = safeStart > 0 ? safeStart : null;
    this.seekHoldUntilMs = safeStart > 0 ? Date.now() + 1200 : 0;

    if (!this.player || !this.ready) return;
    if (this.activeVideoId === videoId) {
      this.lastLoadVideoAtMs = Date.now();
      if (safeStart > 0) this.player.seekTo(safeStart, true);
      this.player.playVideo();
      return;
    }

    const commitLoad = () => {
      if (!this.player || !this.ready || !this.pendingAutoPlay) return;
      const targetId = this.pendingVideoId;
      if (!targetId) return;
      const targetStart = Math.max(0, Number.isFinite(this.pendingStartSec) ? this.pendingStartSec : 0);
      this.activeVideoId = targetId;
      this.lastLoadVideoAtMs = Date.now();
      try {
        this.player.loadVideoById({ videoId: targetId, startSeconds: targetStart });
      } catch {
        // Ignore load errors during rapid transitions
      }
    };

    const elapsedMs = Date.now() - this.lastLoadVideoAtMs;
    if (elapsedMs >= 150 || typeof window === 'undefined') {
      commitLoad();
      return;
    }
    this.pendingLoadTimer = window.setTimeout(() => {
      this.pendingLoadTimer = null;
      commitLoad();
    }, 85);
  }

  public resume() {
    this.pendingAutoPlay = true;
    if (this.player && this.ready) {
      this.player.playVideo();
    }
  }

  public pause() {
    this.clearPendingLoadTimer();
    this.pendingAutoPlay = false;
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // Ignore if not loaded yet
      }
    }
  }

  public seek(sec: number) {
    const safeSec = Number.isFinite(sec) ? Math.max(0, sec) : 0;
    this.pendingStartSec = safeSec;
    this.seekHoldTargetSec = safeSec;
    this.seekHoldUntilMs = Date.now() + 1200;
    if (this.player && this.ready) {
      try {
        this.player.seekTo(safeSec, true);
      } catch {
        // Ignore seek while buffering
      }
    }
  }

  public setVolume(vol0to1: number) {
    this.volume = Math.round(Math.max(0, Math.min(1, vol0to1)) * 100);
    if (this.player && this.ready) {
      try {
        this.player.setVolume(this.volume);
      } catch {
        // noop
      }
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.player && this.ready) {
      try {
        if (muted) this.player.mute();
        else this.player.unMute();
      } catch {
        // noop
      }
    }
  }

  public setPlaybackRate(rate: number) {
    const clamped = Number.isFinite(rate) ? Math.max(0.5, Math.min(2, rate)) : 1;
    this.playbackRate = clamped;
    if (this.player && this.ready) {
      try {
        this.player.setPlaybackRate?.(clamped);
      } catch {
        // noop
      }
    }
  }

  public getCurrentTime(): number | null {
    if (!this.player || !this.ready) return null;
    try {
      const t = this.player.getCurrentTime();
      if (!Number.isFinite(t)) return null;
      if (this.seekHoldTargetSec !== null) {
        if (Math.abs(t - this.seekHoldTargetSec) <= 1.5) {
          this.seekHoldTargetSec = null;
          this.seekHoldUntilMs = 0;
        } else if (Date.now() < this.seekHoldUntilMs) {
          return null;
        } else {
          this.seekHoldTargetSec = null;
          this.seekHoldUntilMs = 0;
        }
      }
      return t;
    } catch {
      return null;
    }
  }

  public getDuration(): number | null {
    if (!this.player || !this.ready) return null;
    try {
      const d = this.player.getDuration();
      return Number.isFinite(d) && d > 0 ? d : null;
    } catch {
      return null;
    }
  }

  public getActiveVideoId(): string | null {
    return this.activeVideoId;
  }

  public getPendingVideoId(): string | null {
    return this.pendingVideoId;
  }

  public getPendingStartSec(): number {
    return Math.max(0, this.pendingStartSec);
  }

  public getPlayerState(): number | null {
    if (!this.player || !this.ready) return null;
    try {
      const s = this.player.getPlayerState();
      return typeof s === 'number' ? s : null;
    } catch {
      return null;
    }
  }
}

export const youtubePlayerController = new VesperYouTubeController();
