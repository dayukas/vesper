import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dns from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { Innertube } from 'youtubei.js';
import { attachPartyWebSocketServer, partyRoomExists } from './server/partyServer.ts';
import {
  SHARE_ID_REGEX,
  sanitizeSharedPlaylistInput,
  sanitizeSharedPlaylistPayload,
  sanitizeSharedTrackInput,
  sanitizeSharedTrackPayload,
  type SharedPlaylistPayload,
  type SharedTrackPayload,
} from './src/utils/playlistShare.ts';
import {
  matchesArtistName,
  pickMatchingAudioDbArtist,
} from './src/utils/artistMatch.ts';
import {
  isIpLiteralAddress,
  isPrivateOrReservedIp,
  sanitizeMimeHeader,
  SlidingWindowRateLimiter,
  validatePublicHttpsUrlSyntax,
} from './src/utils/serverSecurity.ts';
import {
  hasAiDisclosureText,
  isLikelyAiOrSlopTrack,
  isSlopEditVariant,
} from './src/utils/trackQuality.ts';
import { MAX_CURATED_TRACK_SEC } from './src/utils/officialArtwork.ts';
import {
  ALLOWED_AMBIENT_LOOP_FILES,
  cleanAppleSearchTitle,
  decodeSpotifyCanvasResponse,
  encodeSpotifyCanvasRequest,
  extractAppleMotionFromEditorialVideo,
  extractAppleMotionFromHtml,
  extractAppleMusicVideoPageUrlsFromSearchHtml,
  extractAppleMusicVideoPreviewFromHtml,
  extractSpotifyTrackUri,
  generateSpotifyTotp,
  isAllowedDailymotionHostUrl,
  isAllowedSpotifyCanvasUrl,
  matchSpotifyCanvasArchive,
  parseSpotifyCanvasArchive,
  pickAppleMusicVideoPreview,
  pickDailymotionVideoId,
  pickKeylessMoodLoopClip,
  pickMatchingSpotifyTrackUris,
  rankAppleAlbumUrls,
  rankAppleMusicVideoPageUrls,
  rewriteHlsPlaylistUrls,
  shouldCacheCanvasLookup,
  type SpotifyCanvasArchiveIndex,
} from './src/utils/canvasClip.ts';

function sanitizeCleanAlbum(raw: string | undefined | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === 'YouTube Music') return 'Single';
  if (/^[\s,.;:!?•·|/&+\-–—_]+$/.test(cleaned)) return 'Single';
  return cleaned;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Allowlisted upstream API bases (never accept user-supplied URLs)
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const JAMENDO_API_BASE = 'https://api.jamendo.com/v3.0';
const DEEZER_API_BASE = 'https://api.deezer.com';
const AUDIODB_API_BASE = 'https://www.theaudiodb.com/api/v1/json';
const ARCHIVE_API_BASE = 'https://archive.org';
const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2';
const OPENVERSE_API_BASE = 'https://api.openverse.org/v1';
const CCMIXTER_API_BASE = 'https://ccmixter.org/api/query';
const PHISHIN_API_BASE = 'https://phish.in/api/v2';
const LISTENBRAINZ_API_BASE = 'https://api.listenbrainz.org/1';
const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const WIKIMEDIA_API_BASE = 'https://commons.wikimedia.org/w/api.php';
const ITUNES_API_BASE = 'https://itunes.apple.com/search';
const HEARTHIS_API_BASE = 'https://api-v2.hearthis.at';
const RADIO_BROWSER_FALLBACK_HOSTS = [
  'de1.api.radio-browser.info',
  'nl1.api.radio-browser.info',
  'at1.api.radio-browser.info',
] as const;
const VESPER_USER_AGENT = 'VesperMusicPlayer/1.0 (+https://vesper.local)';

const UPSTREAM_TIMEOUT_MS = 8000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries: number) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency for simple LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { expiresAt: Date.now() + this.ttlMs, value });
  }
}

// 6-hour cache for YouTube to protect the 10,000 units/day quota
const youtubeCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 6, 250);
// 2-hour cache for YouTube Music similar-track mixes (getUpNext)
const youtubeSimilarCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 2, 200);
// 30-minute cache for Jamendo & Deezer metadata
const jamendoCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 200);
const deezerCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 250);
// 30-minute cache for public Spotify metadata (never stores audio previews)
const spotifyCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 150);
// 24-hour cache for TheAudioDB artist profiles & MusicBrainz metadata
const audioDbCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 24, 250);
const musicBrainzCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 24, 250);
// 30-minute cache for Internet Archive, Openverse & Radio Browser
const archiveCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 200);
const fmaCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 150);
const hearthisCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 25, 180);
const openverseCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 200);
const ccmixterCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 20, 150);
const phishinCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 60);
const listenBrainzCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 40);
const audiusCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 20, 200);
const wikimediaCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 150);
const radioCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 15, 100);

let deezerCooldownUntil = 0;
const DEEZER_COOLDOWN_MS = 1000 * 60 * 5;
let hearthisCooldownUntil = 0;
const HEARTHIS_COOLDOWN_MS = 1000 * 60 * 2;
let openverseCooldownUntil = 0;
const OPENVERSE_COOLDOWN_MS = 1000 * 60 * 2;

let radioHostsCache: { expiresAt: number; hosts: string[] } = { expiresAt: 0, hosts: [] };
let mbQueue: Promise<void> = Promise.resolve();
let mbLastRequestAt = 0;

// Lazy Innertube singleton for quota-free YouTube Music & YouTube video search + automix
let innertubePromise: Promise<Innertube> | null = null;
let innertubeCooldownUntil = 0;
const INNERTUBE_COOLDOWN_MS = 1000 * 20;

function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      generate_session_locally: true,
      retrieve_player: false,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

function upgradeYouTubeMusicThumb(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || !rawUrl.startsWith('https://')) return undefined;
  return rawUrl.replace(/=w\d+-h\d+([^&]*)$/i, '=w544-h544$1');
}

function parseMmSsDuration(raw: string | undefined): number {
  if (!raw || typeof raw !== 'string') return 0;
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function primaryArtistKey(artist: string): string {
  return artist
    .split(/[,&]| feat\.?| ft\.?/i)[0]
    .trim()
    .toLowerCase();
}

/**
 * 3-tier quota-free YouTube search so tracks never vanish into "Metadata Only":
 *  1. YouTube Music studio songs (type: 'song') — clean square cover art
 *  2. YouTube Music videos (type: 'video') — catches OSTs, scores & regional uploads
 *  3. General YouTube video search — catches rare tracks, romanizations & indie masters
 */
async function searchYouTubeMusicSongs(q: string, limit: number): Promise<Array<Record<string, unknown>>> {
  if (Date.now() < innertubeCooldownUntil) return [];
  const items: Array<Record<string, unknown>> = [];
  const seenIds = new Set<string>();

  const pushTrack = (
    videoId: string,
    title: string,
    artist: string,
    album: string,
    durationSec: number,
    imageUrl: string,
    formatLabel: string
  ) => {
    if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return;
    if (seenIds.has(videoId)) return;
    if (durationSec > 0 && (durationSec < 40 || durationSec > MAX_CURATED_TRACK_SEC)) return;

    const cleanArtist = artist.trim() || 'YouTube Music';
    const cleanAlbum = sanitizeCleanAlbum(album);
    if (
      isLikelyAiOrSlopTrack({
        title,
        artist: cleanArtist,
        album: cleanAlbum,
        durationSec: durationSec || 180,
      })
    ) {
      return;
    }

    seenIds.add(videoId);

    items.push({
      id: `yt-${videoId}`,
      title,
      artist: cleanArtist,
      album: cleanAlbum,
      durationSec: durationSec || 180,
      source: 'youtube',
      playable: true,
      youtubeVideoId: videoId,
      formatLabel,
      genre: '',
      plays: 0,
      addedAt: new Date().toISOString().slice(0, 10),
      artwork: {
        imageUrl,
        palette: ['#180b12', '#D01840', '#F06078'],
        motif: deterministicMotif(videoId),
        monogram: (cleanArtist[0] || title[0] || 'Y').toUpperCase(),
      },
    });
  };

  try {
    const yt = await getInnertube();

    // Tier 1: Official YouTube Music studio songs
    try {
      const songRes = await yt.music.search(q, { type: 'song' });
      const shelves = Array.isArray(songRes.contents) ? songRes.contents : [];
      for (const shelf of shelves) {
        const contents = (shelf as { contents?: unknown[] })?.contents;
        if (!Array.isArray(contents)) continue;
        for (const raw of contents) {
          const entry = raw as {
            id?: string;
            title?: string;
            artists?: Array<{ name?: string }>;
            album?: { name?: string };
            duration?: { seconds?: number; text?: string };
            thumbnail?: { contents?: Array<{ url?: string; width?: number }> };
          };
          const videoId = String(entry?.id || '').trim();
          const title = String(entry?.title || '').trim();
          const artist =
            entry.artists?.map((a) => String(a?.name || '').trim()).filter(Boolean).join(', ') ||
            'YouTube Music';
          const album = String(entry.album?.name || '').trim() || 'YouTube Music';
          const durationSec = Math.round(
            Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
          );
          const thumbs = Array.isArray(entry.thumbnail?.contents) ? entry.thumbnail.contents : [];
          const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
          const imageUrl =
            upgradeYouTubeMusicThumb(bestThumb) ||
            `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

          pushTrack(videoId, title, artist, album, durationSec, imageUrl, 'YouTube Music · Studio');
          if (items.length >= limit) break;
        }
        if (items.length >= limit) break;
      }
    } catch {
      // Continue to Tier 2
    }

    // Check if Tier 1 studio songs actually match the query words closely (Unicode-safe for JP/KR/AR/RU)
    const queryWords = q
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !['official', 'audio', 'video', 'original', 'music', 'lyrics', 'lyric'].includes(w));
    const strongTier1Hits =
      queryWords.length === 0
        ? items.length
        : items.filter((it) => {
            const hay = `${String(it.title || '')} ${String(it.artist || '')}`
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            const hits = queryWords.filter((w) => hay.includes(w)).length;
            return hits >= Math.min(queryWords.length, Math.max(1, Math.ceil(queryWords.length * 0.65)));
          }).length;

    // Tier 2: YouTube Music videos (great for OSTs, soundtracks & non-Art-Track uploads)
    if (items.length < Math.min(3, limit) || strongTier1Hits < 2) {
      const targetLimit = strongTier1Hits < 2 ? Math.max(limit, items.length + 6) : limit;
      try {
        const vidRes = await yt.music.search(q, { type: 'video' });
        const shelves = Array.isArray(vidRes.contents) ? vidRes.contents : [];
        for (const shelf of shelves) {
          const contents = (shelf as { contents?: unknown[] })?.contents;
          if (!Array.isArray(contents)) continue;
          for (const raw of contents) {
            const entry = raw as {
              id?: string;
              title?: string;
              artists?: Array<{ name?: string }>;
              author?: { name?: string };
              duration?: { seconds?: number; text?: string };
              thumbnail?: { contents?: Array<{ url?: string; width?: number }> };
            };
            const videoId = String(entry?.id || '').trim();
            const rawTitle = String(entry?.title || '').trim();
            const durationSec = Math.round(
              Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
            );
            if (durationSec > MAX_CURATED_TRACK_SEC) continue; // skip long mixes/compilations (> 9m)
            const rawChannel =
              entry.artists?.map((a) => String(a?.name || '').trim()).filter(Boolean).join(', ') ||
              String(entry.author?.name || '').trim();
            const parsed = parseYouTubeTitle(rawTitle, rawChannel);
            const thumbs = Array.isArray(entry.thumbnail?.contents) ? entry.thumbnail.contents : [];
            const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
            const imageUrl =
              upgradeYouTubeMusicThumb(bestThumb) ||
              `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

            pushTrack(
              videoId,
              parsed.title,
              parsed.artist,
              'YouTube Music',
              durationSec,
              imageUrl,
              'YouTube Music · Video'
            );
            if (items.length >= targetLimit) break;
          }
          if (items.length >= targetLimit) break;
        }
      } catch {
        // Continue to Tier 3
      }
    }

    // Tier 3: General YouTube video search fallback (catches rare tracks & alt romanizations)
    const strongCombinedHits =
      queryWords.length === 0
        ? items.length
        : items.filter((it) => {
            const hay = `${String(it.title || '')} ${String(it.artist || '')}`
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            const hits = queryWords.filter((w) => hay.includes(w)).length;
            return hits >= Math.min(queryWords.length, Math.max(1, Math.ceil(queryWords.length * 0.65)));
          }).length;

    if (items.length < Math.min(3, limit) || strongCombinedHits < 2) {
      const targetLimit = strongCombinedHits < 2 ? Math.max(limit, items.length + 5) : limit;
      try {
        const ytRes = await yt.search(q, { type: 'video' });
        const videos = Array.isArray(ytRes.videos) ? ytRes.videos : [];
        for (const raw of videos) {
          const entry = raw as {
            id?: string;
            title?: { toString(): string } | string;
            author?: { name?: string };
            duration?: { seconds?: number; text?: string };
            thumbnails?: Array<{ url?: string; width?: number }>;
          };
          const videoId = String(entry?.id || '').trim();
          const rawTitle = String(entry?.title?.toString() || '').trim();
          const durationSec = Math.round(
            Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
          );
          if (durationSec > MAX_CURATED_TRACK_SEC) continue;
          const parsed = parseYouTubeTitle(rawTitle, String(entry.author?.name || '').trim());
          const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
          const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
          const imageUrl =
            (bestThumb && bestThumb.startsWith('https://') ? bestThumb : '') ||
            `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

          pushTrack(
            videoId,
            parsed.title,
            parsed.artist,
            'YouTube Music',
            durationSec,
            imageUrl,
            'YouTube · Full Song'
          );
          if (items.length >= targetLimit) break;
        }
      } catch {
        // Ignore tier 3 failure
      }
    }

    // Bubble strong query matches to the top while preferring studio originals over slowed/reverb edits
    if (queryWords.length > 0 && strongTier1Hits < 2) {
      items.sort((a, b) => {
        const scoreItem = (it: Record<string, unknown>) => {
          const hay = `${String(it.title || '')} ${String(it.artist || '')}`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          const hits = queryWords.filter((w) => hay.includes(w)).length;
          const studioBonus = String(it.formatLabel || '').includes('Studio') ? 0.25 : 0;
          const editPenalty = isSlopEditVariant(String(it.title || '')) ? -0.6 : 0;
          return hits + studioBonus + editPenalty;
        };
        return scoreItem(b) - scoreItem(a);
      });
    }

    return items.slice(0, Math.max(limit, strongTier1Hits < 2 ? Math.min(items.length, limit + 4) : limit));
  } catch {
    innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
    innertubePromise = null;
    return items;
  }
}

async function getYouTubeMusicSimilar(
  seedVideoId: string,
  limit: number,
  seedArtist = ''
): Promise<Array<Record<string, unknown>>> {
  if (Date.now() < innertubeCooldownUntil) return [];
  try {
    const yt = await getInnertube();
    const up = await yt.music.getUpNext(seedVideoId, true);
    const contents = Array.isArray(up?.contents) ? up.contents : [];
    const seenIds = new Set<string>([seedVideoId]);
    const seenTitles = new Set<string>();
    const parsed: Array<Record<string, unknown>> = [];

    for (const raw of contents) {
      const entry = raw as {
        video_id?: string;
        title?: { toString(): string } | string;
        artists?: Array<{ name?: string }>;
        album?: { name?: string; year?: string | number };
        duration?: { seconds?: number; text?: string };
        thumbnail?: Array<{ url?: string; width?: number }>;
      };
      const videoId = String(entry?.video_id || '').trim();
      const title = String(entry?.title?.toString() || '').trim();
      if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) continue;
      if (seenIds.has(videoId)) continue;
      const titleKey = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (titleKey && seenTitles.has(titleKey)) continue;

      const durationSec = Math.round(
        Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
      );
      if (durationSec > 0 && (durationSec < 40 || durationSec > MAX_CURATED_TRACK_SEC)) continue;

      const artist =
        entry.artists?.map((a) => String(a?.name || '').trim()).filter(Boolean).join(', ') ||
        'YouTube Music';
      const album = sanitizeCleanAlbum(String(entry.album?.name || '').trim());
      if (isSlopEditVariant(title)) continue;
      if (isLikelyAiOrSlopTrack({ title, artist, album, durationSec: durationSec || 180 })) continue;

      seenIds.add(videoId);
      if (titleKey) seenTitles.add(titleKey);

      const yearNum = Number(entry.album?.year || 0);
      const thumbs = Array.isArray(entry.thumbnail) ? entry.thumbnail : [];
      const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
      const imageUrl =
        upgradeYouTubeMusicThumb(bestThumb) ||
        `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

      parsed.push({
        id: `yt-${videoId}`,
        title,
        artist,
        album,
        durationSec: durationSec || 180,
        source: 'youtube',
        playable: true,
        youtubeVideoId: videoId,
        formatLabel: 'YouTube Music · Studio',
        genre: '',
        year: Number.isFinite(yearNum) && yearNum > 1900 ? yearNum : undefined,
        plays: 0,
        addedAt: new Date().toISOString().slice(0, 10),
        artwork: {
          imageUrl,
          palette: ['#180b12', '#D01840', '#F06078'],
          motif: deterministicMotif(videoId),
          monogram: (artist[0] || title[0] || 'Y').toUpperCase(),
        },
      });
    }

    const otherArtists: Array<Record<string, unknown>> = [];
    const sameArtist: Array<Record<string, unknown>> = [];

    for (const item of parsed) {
      const itemArtist = String(item.artist || '');
      if (seedArtist && itemArtist && matchesArtistName(itemArtist, seedArtist)) {
        sameArtist.push(item);
      } else {
        otherArtists.push(item);
      }
    }

    const diversified: Array<Record<string, unknown>> = [];
    const overflow: Array<Record<string, unknown>> = [];
    const usedIds = new Set<string>();
    const artistCount = new Map<string, number>();
    let otherCursor = 0;
    let sameCursor = 0;

    while (diversified.length < limit && (otherCursor < otherArtists.length || sameCursor < sameArtist.length)) {
      const slot = diversified.length;
      const shouldTrySame = slot > 0 && slot % 4 === 3 && sameCursor < sameArtist.length;
      const candidate = shouldTrySame
        ? sameArtist[sameCursor++]
        : otherCursor < otherArtists.length
        ? otherArtists[otherCursor++]
        : sameArtist[sameCursor++];
      if (!candidate) break;

      const cid = String(candidate.id);
      if (usedIds.has(cid)) continue;
      const aKey = primaryArtistKey(String(candidate.artist || ''));
      const count = artistCount.get(aKey) || 0;
      const prevKey = diversified.length > 0 ? primaryArtistKey(String(diversified[diversified.length - 1].artist || '')) : '';

      if ((aKey && aKey === prevKey) || count >= 2) {
        overflow.push(candidate);
        continue;
      }

      usedIds.add(cid);
      artistCount.set(aKey, count + 1);
      diversified.push(candidate);
    }

    for (const extra of overflow) {
      if (diversified.length >= limit) break;
      const cid = String(extra.id);
      if (!usedIds.has(cid)) {
        usedIds.add(cid);
        diversified.push(extra);
      }
    }

    return diversified.slice(0, limit);
  } catch {
    innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
    innertubePromise = null;
    return [];
  }
}

async function getRadioBrowserHosts(): Promise<string[]> {
  if (Date.now() < radioHostsCache.expiresAt && radioHostsCache.hosts.length > 0) {
    return radioHostsCache.hosts;
  }
  const discovered: string[] = [];
  try {
    const records = await dns.resolveSrv('_api._tcp.radio-browser.info');
    for (const rec of records) {
      const host = String(rec.name || '').trim().toLowerCase().replace(/\.$/, '');
      if (/^[a-z0-9-]+\.api\.radio-browser\.info$/.test(host) && !discovered.includes(host)) {
        discovered.push(host);
      }
    }
  } catch {
    // Fallback to static mirrors below
  }
  for (const fallback of RADIO_BROWSER_FALLBACK_HOSTS) {
    if (!discovered.includes(fallback)) discovered.push(fallback);
  }
  radioHostsCache = { expiresAt: Date.now() + 1000 * 60 * 60, hosts: discovered };
  return discovered;
}

async function fetchMusicBrainzJson(url: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  let release!: () => void;
  const prev = mbQueue;
  mbQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    const waitMs = Math.max(0, 1050 - (Date.now() - mbLastRequestAt));
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    mbLastRequestAt = Date.now();
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': VESPER_USER_AGENT,
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: await res.json() };
  } finally {
    release();
  }
}

function getSecret(name: string): string {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

function clampLimit(raw: unknown, fallback: number, max = 30): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(parsed)));
}

function sanitizeQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function parseIsoDurationSec(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
}

function parseYouTubeTitle(rawTitle: string, channelTitle: string): { artist: string; title: string } {
  const decoded = decodeHtmlEntities(rawTitle || '').trim();
  const cleanChannel = decodeHtmlEntities(channelTitle || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();

  const stripped = decoded
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|hd|4k|hq|visualizer|mv|prod\.?[^\)\]]*)[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const sepMatch = stripped.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
  if (sepMatch) {
    const artist = sepMatch[1].trim();
    const title = sepMatch[2].trim();
    if (artist.length >= 1 && title.length >= 1 && artist.length <= 60) {
      return { artist, title };
    }
  }

  return {
    artist: cleanChannel || 'YouTube Music',
    title: stripped || decoded || 'Untitled Video',
  };
}

const MOTIFS = ['rings', 'waves', 'grid', 'horizon', 'bars', 'prism'] as const;

function deterministicMotif(seed: string): (typeof MOTIFS)[number] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return parsed.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

function scrubSecretFromUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.searchParams.has('client_id');
  } catch {
    return false;
  }
}

function isAllowedJamendoMediaHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'jamendo.com' || host.endsWith('.jamendo.com');
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': VESPER_USER_AGENT, ...extraHeaders },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = await res.json();
  return { ok: true, status: res.status, data };
}

async function fetchDeezerJson(url: string): Promise<{ ok: boolean; status: number; data: unknown; cooledDown?: boolean }> {
  if (Date.now() < deezerCooldownUntil) {
    return { ok: false, status: 403, data: null, cooledDown: true };
  }
  try {
    const resp = await fetchJsonWithTimeout(url, 6000);
    if (!resp.ok && (resp.status === 403 || resp.status === 429 || resp.status >= 500)) {
      deezerCooldownUntil = Date.now() + DEEZER_COOLDOWN_MS;
    }
    return resp;
  } catch {
    deezerCooldownUntil = Date.now() + DEEZER_COOLDOWN_MS;
    return { ok: false, status: 502, data: null };
  }
}

async function fetchTextWithTimeout(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetch(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'User-Agent': 'VesperMusicPlayer/1.0 (+https://vesper.local)',
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, text: '' };
  }
  const text = await res.text();
  return { ok: true, status: res.status, text };
}

type SpotifyResourceKind = 'track' | 'album' | 'playlist';

interface ParsedSpotifyLink {
  kind: SpotifyResourceKind;
  id: string;
  canonicalUrl: string;
}

const SPOTIFY_ID_RE = /^[A-Za-z0-9]{15,30}$/;
const SPOTIFY_KINDS = new Set<string>(['track', 'album', 'playlist']);

function parseSpotifyPublicLink(raw: string): ParsedSpotifyLink | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;

  // Handle spotify:(track|album|playlist):<id> URIs
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{15,30})$/);
  if (uriMatch) {
    const kind = uriMatch[1] as SpotifyResourceKind;
    const id = uriMatch[2];
    return {
      kind,
      id,
      canonicalUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  // Allow users to omit https:// or pass http:// for exact open.spotify.com/ prefix
  const candidate = trimmed.startsWith('open.spotify.com/')
    ? `https://${trimmed}`
    : trimmed.startsWith('http://open.spotify.com/')
    ? trimmed.replace(/^http:/i, 'https:')
    : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'open.spotify.com') {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let idx = 0;
  if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx] === 'embed') {
    idx += 1;
  }
  // Support legacy /user/<username>/playlist/<id> share links
  if (segments[idx]?.toLowerCase() === 'user' && segments[idx + 2]?.toLowerCase() === 'playlist') {
    idx += 2;
  }

  const rawKind = segments[idx]?.toLowerCase();
  const rawId = segments[idx + 1];
  if (!rawKind || !rawId || !SPOTIFY_KINDS.has(rawKind) || !SPOTIFY_ID_RE.test(rawId)) {
    return null;
  }

  const kind = rawKind as SpotifyResourceKind;
  return {
    kind,
    id: rawId,
    canonicalUrl: `https://open.spotify.com/${kind}/${rawId}`,
  };
}

async function resolveSpotifyShortLinkIfNeeded(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  const candidate = /^spotify\.link\//i.test(trimmed) || /^spoti\.fi\//i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  let currentUrl: URL;
  try {
    currentUrl = new URL(candidate);
  } catch {
    return trimmed;
  }
  const host = currentUrl.hostname.toLowerCase();
  if (currentUrl.protocol !== 'https:' || (host !== 'spotify.link' && host !== 'spoti.fi')) {
    return trimmed;
  }
  try {
    let urlStr = currentUrl.toString();
    for (let hop = 0; hop < 3; hop++) {
      const resp = await fetch(urlStr, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': VESPER_USER_AGENT },
        signal: AbortSignal.timeout(5000),
      });
      const loc = resp.headers.get('location');
      if (!loc) break;
      const next = new URL(loc, urlStr);
      const nextHost = next.hostname.toLowerCase();
      if (next.protocol === 'https:' && nextHost === 'open.spotify.com') {
        return next.toString();
      }
      if (next.protocol === 'https:' && (nextHost === 'spotify.link' || nextHost === 'spoti.fi')) {
        urlStr = next.toString();
        continue;
      }
      break;
    }
  } catch {
    // Fall through cleanly
  }
  return trimmed;
}

function cleanSpotifyText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractReleaseDateString(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().slice(0, 10);
  }
  if (raw && typeof raw === 'object') {
    const iso = (raw as { isoString?: unknown }).isoString;
    if (typeof iso === 'string' && iso.trim()) {
      return iso.trim().slice(0, 10);
    }
  }
  return undefined;
}

function pickSpotifyCoverUrl(entity: Record<string, unknown>, fallbackUrl?: string): string | undefined {
  const visual = entity.visualIdentity as { image?: Array<{ url?: string; maxWidth?: number }> } | undefined;
  if (Array.isArray(visual?.image) && visual.image.length > 0) {
    const valid = visual.image
      .map((img) => ({ url: safeHttpsUrl(img?.url), w: Number(img?.maxWidth || 0) }))
      .filter((img): img is { url: string; w: number } => Boolean(img.url))
      .sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }

  const coverArt = entity.coverArt as { sources?: Array<{ url?: string; width?: number }> } | undefined;
  if (Array.isArray(coverArt?.sources) && coverArt.sources.length > 0) {
    const valid = coverArt.sources
      .map((src) => ({ url: safeHttpsUrl(src?.url), w: Number(src?.width || 0) }))
      .filter((src): src is { url: string; w: number } => Boolean(src.url))
      .sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }

  return safeHttpsUrl(fallbackUrl);
}

interface SpotifyExtractedTrack {
  spotifyUri?: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl?: string;
  releaseDate?: string;
}

function extractSpotifyEmbedEntity(html: string): Record<string, unknown> | null {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) return null;
  try {
    const parsed = JSON.parse(match[1]) as {
      props?: { pageProps?: { state?: { data?: { entity?: Record<string, unknown> } } } };
    };
    const entity = parsed?.props?.pageProps?.state?.data?.entity;
    return entity && typeof entity === 'object' ? entity : null;
  } catch {
    return null;
  }
}

interface YouTubeSearchItem {
  id?: { videoId?: string } | string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
      maxres?: { url?: string };
    };
  };
}

interface YouTubeVideoDetail {
  id?: string;
  snippet?: YouTubeSearchItem['snippet'];
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string };
  status?: { embeddable?: boolean };
}

function mapYouTubeVideo(item: YouTubeVideoDetail) {
  const videoId = typeof item.id === 'string' ? item.id : '';
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  if (item.status && item.status.embeddable === false) return null;

  const snippet = item.snippet ?? {};
  const description = typeof snippet.description === 'string' ? snippet.description.slice(0, 800) : '';
  if (description && hasAiDisclosureText(description)) return null;

  const { artist, title } = parseYouTubeTitle(snippet.title || '', snippet.channelTitle || '');
  const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
  if (durationSec > 0 && (durationSec < 40 || durationSec > MAX_CURATED_TRACK_SEC)) return null;
  if (
    isLikelyAiOrSlopTrack({
      title,
      artist,
      album: 'Single',
      subtitle: description,
      durationSec: durationSec || 210,
    })
  ) {
    return null;
  }

  const views = Number(item.statistics?.viewCount || 0);
  const yearMatch = snippet.publishedAt?.match(/\d{4}/);
  const thumb =
    safeHttpsUrl(snippet.thumbnails?.high?.url) ||
    safeHttpsUrl(snippet.thumbnails?.medium?.url) ||
    safeHttpsUrl(snippet.thumbnails?.default?.url);

  return {
    id: `yt-${videoId}`,
    youtubeVideoId: videoId,
    title,
    artist,
    album: 'Single',
    durationSec: durationSec > 0 ? durationSec : 210,
    source: 'youtube',
    playable: true,
    formatLabel: 'YouTube · Full Song',
    genre: '',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    energy: 0.65,
    plays: Number.isFinite(views) && views > 0 ? views : 0,
    addedAt: new Date().toISOString().slice(0, 10),
    subtitle: decodeHtmlEntities(snippet.channelTitle || ''),
    artwork: {
      imageUrl: thumb,
      palette: ['#18060a', '#4a0f1c', '#f06078'],
      motif: deterministicMotif(videoId),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

interface JamendoTrackRaw {
  id?: string | number;
  name?: string;
  duration?: number;
  artist_name?: string;
  album_name?: string;
  album_image?: string;
  image?: string;
  audio?: string;
  releasedate?: string;
  musicinfo?: {
    tags?: {
      genres?: string[];
    };
  };
}

function mapJamendoTrack(raw: JamendoTrackRaw) {
  const id = String(raw.id ?? '').trim();
  if (!/^\d{1,12}$/.test(id)) return null;
  const audioUrl = safeHttpsUrl(raw.audio);
  if (!audioUrl) return null;

  const yearMatch = raw.releasedate?.match(/\d{4}/);
  const rawGenre = raw.musicinfo?.tags?.genres?.[0] || 'Creative Commons';
  const title = (raw.name || 'Untitled').trim();
  // Never leak client_id inside audio URLs sent to the client
  const streamUrl = scrubSecretFromUrl(audioUrl) ? `/api/jamendo/stream/${id}` : audioUrl;

  return {
    id: `jam-${id}`,
    title,
    artist: (raw.artist_name || 'Jamendo Artist').trim(),
    album: (raw.album_name || 'Jamendo Release').trim(),
    durationSec: typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 200,
    source: 'jamendo',
    playable: true,
    streamUrl,
    formatLabel: 'Jamendo · CC MP3',
    genre: rawGenre.charAt(0).toUpperCase() + rawGenre.slice(1),
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    energy: 0.58,
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    synthRootHz: 138.59,
    artwork: {
      imageUrl: safeHttpsUrl(raw.album_image) || safeHttpsUrl(raw.image),
      palette: ['#160c14', '#381a2c', '#f06078'],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

interface DeezerTrackRaw {
  id?: number;
  title?: string;
  isrc?: string;
  duration?: number;
  preview?: string;
  rank?: number;
  artist?: { name?: string };
  album?: {
    id?: number;
    title?: string;
    cover_big?: string;
    cover_medium?: string;
    cover_xl?: string;
  };
  release_date?: string;
}

interface DeezerAlbumRaw {
  id?: number;
  title?: string;
  cover_big?: string;
  cover_medium?: string;
  cover_xl?: string;
  release_date?: string;
  nb_tracks?: number;
  artist?: { name?: string };
  genres?: { data?: Array<{ name?: string }> };
}

function mapDeezerTrack(raw: DeezerTrackRaw) {
  const id = String(raw.id ?? '');
  if (!/^\d{1,15}$/.test(id)) return null;
  const preview = safeHttpsUrl(raw.preview);
  const title = (raw.title || 'Untitled').trim();
  const cover =
    safeHttpsUrl(raw.album?.cover_big) ||
    safeHttpsUrl(raw.album?.cover_xl) ||
    safeHttpsUrl(raw.album?.cover_medium);
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const fullDur = typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 0;

  const releaseDate =
    typeof raw.release_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.release_date)
      ? raw.release_date.slice(0, 10)
      : undefined;

  return {
    id: `dzr-${id}`,
    title,
    artist: (raw.artist?.name || 'Unknown Artist').trim(),
    album: (raw.album?.title || 'Deezer Release').trim(),
    durationSec: preview ? 30 : fullDur || 180,
    fullDurationSec: fullDur > 0 ? fullDur : undefined,
    isrc: typeof raw.isrc === 'string' && raw.isrc.trim() ? raw.isrc.trim().toUpperCase() : undefined,
    source: 'deezer',
    playable: Boolean(preview),
    isPreview: Boolean(preview),
    streamUrl: preview,
    formatLabel: preview ? 'Deezer · 30s Preview' : 'Deezer · Metadata',
    genre: 'Pop',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    releaseDate,
    energy: 0.64,
    plays: typeof raw.rank === 'number' && raw.rank > 0 ? raw.rank : 0,
    addedAt: new Date().toISOString().slice(0, 10),
    subtitle: fullDur > 0 ? `Deezer 30s preview (full length ${Math.floor(fullDur / 60)}:${String(fullDur % 60).padStart(2, '0')})` : 'Deezer 30s preview',
    artwork: {
      imageUrl: cover,
      palette: ['#130b14', '#33152a', '#f06078'],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

function mapDeezerAlbum(raw: DeezerAlbumRaw, artistFallback?: string) {
  const id = String(raw.id ?? '');
  if (!/^\d{1,15}$/.test(id)) return null;
  const title = (raw.title || 'Untitled Album').trim();
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const releaseDate =
    typeof raw.release_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.release_date)
      ? raw.release_date.slice(0, 10)
      : undefined;
  const cover =
    safeHttpsUrl(raw.cover_big) ||
    safeHttpsUrl(raw.cover_xl) ||
    safeHttpsUrl(raw.cover_medium);

  return {
    id: `deezer-alb-${id}`,
    title,
    artist: (raw.artist?.name || artistFallback || 'Unknown Artist').trim(),
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    releaseDate,
    coverUrl: cover,
    palette: ['#140a14', '#34162c', '#f06078'],
    motif: deterministicMotif(id),
    monogram: title.slice(0, 2).toUpperCase(),
    source: 'deezer',
    trackCount: typeof raw.nb_tracks === 'number' ? raw.nb_tracks : undefined,
    genre: raw.genres?.data?.[0]?.name,
    releaseId: id,
  };
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const shareWriteLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 20 });
  const audioDownloadLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 40 });
  const audioStreamLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 120 });
  const canvasLookupLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 120 });
  const artworkProxyLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 300 });
  const generalApiLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 240 });

  // Global security headers compatible with YouTube IFrame Player, Google Auth popups, & preview iframes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Origin-Agent-Cluster', '?1');
    if (IS_PROD && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Per-IP sliding-window rate limiting for API routes
  app.use('/api', (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const pathName = req.path;
    let limiter = generalApiLimiter;
    let bucketPrefix = 'gen';

    if (req.method === 'POST' && (pathName === '/playlists/share' || pathName === '/tracks/share')) {
      limiter = shareWriteLimiter;
      bucketPrefix = 'share';
    } else if (pathName === '/audio/download') {
      limiter = audioDownloadLimiter;
      bucketPrefix = 'dl';
    } else if (pathName === '/canvas/lookup') {
      limiter = canvasLookupLimiter;
      bucketPrefix = 'canvas';
    } else if (
      pathName === '/audio/stream' ||
      pathName === '/ccmixter/stream' ||
      pathName.startsWith('/jamendo/stream/') ||
      pathName.startsWith('/canvas/ambient-loop/') ||
      pathName === '/canvas/hls-proxy'
    ) {
      limiter = audioStreamLimiter;
      bucketPrefix = 'stream';
    } else if (pathName === '/artwork/proxy') {
      limiter = artworkProxyLimiter;
      bucketPrefix = 'art';
    }

    const decision = limiter.consume(`${bucketPrefix}:${ip}`);
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSec));
      res.setHeader('Cache-Control', 'no-store');
      res.status(429).json({
        error: `Rate limit exceeded. Please wait ${decision.retryAfterSec}s before retrying.`,
      });
      return;
    }
    next();
  });

  // 1. Provider availability (booleans only — NEVER exposes secrets)
  app.get('/api/providers/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      youtube: true,
      jamendo: Boolean(getSecret('JAMENDO_CLIENT_ID')),
      audius: true,
      hearthis: true,
      internetArchive: true,
      fma: true,
      deezer: true,
      itunes: true,
      musicBrainz: true,
      coverArtArchive: true,
      theAudioDb: true,
      lrclib: true,
      openverse: true,
      ccmixter: true,
      wikimedia: true,
      phishin: true,
      listenBrainz: true,
      spotifyCanvasConfigured: Boolean(getSecret('SPOTIFY_SP_DC') || getSecret('SPOTIFY_ACCESS_TOKEN')),
      spotifyCanvasTokenOk: Boolean(
        getSecret('SPOTIFY_ACCESS_TOKEN') ||
          (cachedSpotifyUserToken && Date.now() < cachedSpotifyUserToken.expiresAt)
      ),
      spotifyCanvasStatus:
        getSecret('SPOTIFY_SP_DC') || getSecret('SPOTIFY_ACCESS_TOKEN')
          ? spotifyCanvasLastErrorKind
          : 'missing_secret',
    });
  });

  // 2. YouTube Music & Video 3-tier search (quota-free Innertube first, Data API v3 fallback, cached 6h)
  app.get('/api/youtube/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 40);
    if (!q) {
      res.json({ tracks: [], configured: true, online: true, cached: false });
      return;
    }

    const cacheKey = `search:${q.toLowerCase()}:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    // Try quota-free 3-tier YouTube Music / Video search first
    const ytmTracks = await searchYouTubeMusicSongs(q, limit);
    if (ytmTracks.length > 0) {
      const payload = { tracks: ytmTracks, configured: true, online: true, cached: false };
      youtubeCache.set(cacheKey, payload);
      res.json(payload);
      return;
    }

    const apiKey = getSecret('YOUTUBE_API_KEY');
    if (!apiKey) {
      res.json({ tracks: [], configured: true, online: true, cached: false });
      return;
    }

    try {
      const searchParams = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        videoEmbeddable: 'true',
        maxResults: String(limit),
        q,
        key: apiKey,
      });
      const searchResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
      if (!searchResp.ok) {
        const quotaExceeded = searchResp.status === 403 || searchResp.status === 429;
        res.status(quotaExceeded ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: quotaExceeded ? 'YouTube daily quota reached. Using fallback sources.' : 'YouTube search unavailable.',
        });
        return;
      }

      const items = ((searchResp.data as { items?: YouTubeSearchItem[] })?.items ?? []);
      const ids = items
        .map((it) => (typeof it.id === 'object' && it.id?.videoId ? it.id.videoId : ''))
        .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id));

      if (ids.length === 0) {
        const emptyPayload = { tracks: [], configured: true, online: true, cached: false };
        youtubeCache.set(cacheKey, emptyPayload);
        res.json(emptyPayload);
        return;
      }

      const detailsParams = new URLSearchParams({
        part: 'snippet,contentDetails,statistics,status',
        id: ids.join(','),
        key: apiKey,
      });
      const detailsResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${detailsParams.toString()}`);
      const detailItems = detailsResp.ok
        ? ((detailsResp.data as { items?: YouTubeVideoDetail[] })?.items ?? [])
        : items.map((it) => ({
            id: typeof it.id === 'object' ? it.id?.videoId : undefined,
            snippet: it.snippet,
          }));

      const tracks = detailItems.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({
        tracks: [],
        configured: true,
        online: false,
        error: 'YouTube search temporarily unreachable.',
      });
    }
  });

  // 2b. YouTube Music real similar-track automix (Spotify-like related songs)
  app.get('/api/youtube/similar', async (req: Request, res: Response) => {
    const rawVideoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const artist = sanitizeQuery(req.query.artist);
    const title = sanitizeQuery(req.query.title);
    const limit = clampLimit(req.query.limit, 12, 35);

    const validVideoId = /^[a-zA-Z0-9_-]{6,20}$/.test(rawVideoId) ? rawVideoId : '';
    if (!validVideoId && !artist && !title) {
      res.json({ tracks: [], seedVideoId: null, online: true, cached: false });
      return;
    }

    const cacheKey = validVideoId
      ? `sim:id:${validVideoId}:${limit}:${artist.toLowerCase()}`
      : `sim:q:${artist.toLowerCase()}:${title.toLowerCase()}:${limit}`;
    const cached = youtubeSimilarCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      let resolvedVideoId = validVideoId;
      let resolvedArtist = artist;
      let matchedSeedTrack: Record<string, unknown> | null = null;

      if (!resolvedVideoId) {
        const seedQuery = `${artist} ${title}`.trim();
        let found = await searchYouTubeMusicSongs(seedQuery, 8);
        let best = artist
          ? found.find((candidate) => matchesArtistName(String(candidate.artist || ''), artist))
          : found[0];

        // If the first search only returned songs where `artist` appeared in the title (e.g. "Stormy Saxphone"),
        // verify a real top track for `artist` via Deezer and seed YouTube Music from that song.
        if (!best && artist && !title) {
          try {
            const dzResp = await fetchJsonWithTimeout(
              `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(`artist:"${artist}"`)}&limit=6`
            );
            const dzData = (dzResp.ok ? (dzResp.data as { data?: Array<{ title?: string; artist?: { name?: string } }> }) : null)?.data ?? [];
            const dzSong = dzData.find(
              (item) => item?.title && item?.artist?.name && matchesArtistName(item.artist.name, artist)
            );
            if (dzSong?.title) {
              const refined = await searchYouTubeMusicSongs(`${artist} ${dzSong.title}`, 6);
              found = refined;
              best =
                refined.find((candidate) => matchesArtistName(String(candidate.artist || ''), artist)) ??
                refined[0];
            }
          } catch {
            // Fall through gracefully
          }
        }

        if (!best && !artist) {
          best = found[0];
        }

        if (best && typeof best.youtubeVideoId === 'string') {
          resolvedVideoId = best.youtubeVideoId;
          matchedSeedTrack = best;
          if (!resolvedArtist && typeof best.artist === 'string') {
            resolvedArtist = best.artist;
          }
        }
      }

      if (!resolvedVideoId) {
        res.json({ tracks: [], seedVideoId: null, online: true, cached: false });
        return;
      }

      const rawTracks = await getYouTubeMusicSimilar(resolvedVideoId, limit, resolvedArtist);
      // When invoked as an Artist Mix (no explicit videoId/title), open with the verified artist seed track
      let tracks = rawTracks;
      if (
        !validVideoId &&
        !title &&
        matchedSeedTrack &&
        typeof matchedSeedTrack.id === 'string' &&
        !rawTracks.some((t) => t.id === matchedSeedTrack?.id)
      ) {
        tracks = [matchedSeedTrack, ...rawTracks].slice(0, limit);
      }
      const payload = {
        tracks,
        seedVideoId: resolvedVideoId,
        online: true,
        cached: false,
      };
      if (tracks.length > 0) {
        youtubeSimilarCache.set(cacheKey, payload);
      }
      res.json(payload);
    } catch {
      res.json({
        tracks: [],
        seedVideoId: validVideoId || null,
        online: false,
      });
    }
  });

  // 3. YouTube Trending Music (1 quota unit, cached 6h)
  app.get('/api/youtube/trending', async (req: Request, res: Response) => {
    const apiKey = getSecret('YOUTUBE_API_KEY');
    if (!apiKey) {
      res.json({ tracks: [], configured: false, online: true, cached: false });
      return;
    }

    const limit = clampLimit(req.query.limit, 12, 24);
    const cacheKey = `trending:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      const params = new URLSearchParams({
        part: 'snippet,contentDetails,statistics,status',
        chart: 'mostPopular',
        videoCategoryId: '10',
        maxResults: String(limit),
        key: apiKey,
      });
      const resp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${params.toString()}`);
      if (!resp.ok) {
        res.status(resp.status === 403 || resp.status === 429 ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: 'YouTube trending temporarily unavailable.',
        });
        return;
      }

      const items = (resp.data as { items?: YouTubeVideoDetail[] })?.items ?? [];
      const tracks = items.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false, error: 'YouTube trending unreachable.' });
    }
  });

  // 3b. Spotify Canvas-style short visual clip lookup
  // Tier 1: Official Spotify Canvas (spclient protobuf via SPOTIFY_SP_DC / Pathfinder / archived canvas)
  // Tier 2: Apple Music Motion Artwork (.m3u8 via amp-api editorialVideo + album HTML fallback)
  // Tier 3: Official iTunes Music Video H.264 preview (.m4v)
  // Tier 4: Keyless Dailymotion Official MV HLS stream (via same-origin /api/canvas/hls-proxy)
  // Tier 5: Quota-free Innertube MV / visualizer loop
  // Tier 6: Pexels / Pixabay / keyless Archive.org VJ mood loop fallback
  const canvasLookupCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 12, 400);
  const canvasMissCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 1, 300);
  const appleMotionAlbumCache = new TtlCache<{ url?: string; aspect?: 'tall' | 'square'; posterUrl?: string }>(
    1000 * 60 * 60 * 24,
    300
  );
  const dailymotionClipCache = new TtlCache<{ hlsUrl?: string }>(1000 * 60 * 60 * 6, 300);
  const ambientLoopCache = new TtlCache<Buffer>(1000 * 60 * 60 * 12, 20);
  const ambientLoopInFlight = new Map<string, Promise<Buffer | null>>();

  async function fetchAmbientLoopBuffer(file: string): Promise<Buffer | null> {
    if (!ALLOWED_AMBIENT_LOOP_FILES.has(file)) return null;
    const cached = ambientLoopCache.get(file);
    if (cached) return cached;

    let pending = ambientLoopInFlight.get(file);
    if (!pending) {
      pending = (async (): Promise<Buffer | null> => {
        const upstreamUrl = `https://archive.org/download/4_SLOWBEATS/${file}`;
        for (let attempt = 0; attempt < 2; attempt++) {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 8000);
          try {
            const resp = await fetch(upstreamUrl, {
              headers: {
                'User-Agent': VESPER_USER_AGENT,
                Accept: 'video/mp4,*/*',
              },
              redirect: 'follow',
              signal: ctrl.signal,
            });
            if (!resp.ok) continue;
            const cl = Number(resp.headers.get('content-length') || 0);
            if (cl > 4_000_000) return null;
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length < 1024 || buf.length > 4_000_000) continue;
            ambientLoopCache.set(file, buf);
            return buf;
          } catch {
            // Retry once on transient archive.org stall
          } finally {
            clearTimeout(tid);
          }
        }
        // Last resort if archive.org stalls on this specific file: serve any warm cached VJ loop
        for (const candidateFile of ALLOWED_AMBIENT_LOOP_FILES) {
          const warm = ambientLoopCache.get(candidateFile);
          if (warm) return warm;
        }
        return null;
      })().finally(() => {
        ambientLoopInFlight.delete(file);
      });
      ambientLoopInFlight.set(file, pending);
    }
    return pending;
  }

  // Gently pre-warm a few tiny (~230KB) ambient VJ loops sequentially so archive.org never throttles parallel startup fetches
  setTimeout(() => {
    void (async () => {
      for (const f of ['011_512kb.mp4', '007_512kb.mp4', '015_512kb.mp4']) {
        await fetchAmbientLoopBuffer(f);
      }
    })();
  }, 500).unref();

  app.get('/api/canvas/ambient-loop/:file', async (req: Request, res: Response) => {
    const file = String(req.params.file || '').trim();
    if (!ALLOWED_AMBIENT_LOOP_FILES.has(file)) {
      res.status(404).end();
      return;
    }

    const buf = await fetchAmbientLoopBuffer(file);
    if (!buf) {
      res.status(502).end();
      return;
    }

    const total = buf.length;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const range = req.headers.range;
    if (typeof range === 'string') {
      const m = range.match(/^bytes=(\d+)-(\d*)$/);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
        if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && start < total) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(end - start + 1));
          res.end(buf.subarray(start, end + 1));
          return;
        }
      }
      res.status(416);
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }

    res.setHeader('Content-Length', String(total));
    res.end(buf);
  });

  let cachedAppleDevToken: { token: string; expiresAt: number } | null = null;
  let cachedSpotifyCanvasArchive: { index: SpotifyCanvasArchiveIndex; expiresAt: number } | null = null;
  let cachedSpotifyTotpSecrets: { entries: Array<{ ver: string; bytes: number[] }>; expiresAt: number } | null = null;
  let cachedSpotifyUserToken: { token: string; fp: string; expiresAt: number } | null = null;
  let cachedSpotifyAnonToken: { token: string; expiresAt: number } | null = null;
  let spotifyCanvasLastErrorKind:
    | 'none'
    | 'missing_secret'
    | 'totp_rejected'
    | 'cookie_expired_or_anon'
    | 'network' = 'none';

  const MAX_APPLE_HTML_BYTES = 1_600_000;

  async function getAppleMusicDeveloperToken(): Promise<string | null> {
    if (cachedAppleDevToken && Date.now() < cachedAppleDevToken.expiresAt) {
      return cachedAppleDevToken.token;
    }
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 3500);
    try {
      const browseResp = await fetch('https://music.apple.com/us/browse', {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html',
        },
        signal: ctrl.signal,
      });
      if (!browseResp.ok) return null;
      const html = (await browseResp.text()).slice(0, MAX_APPLE_HTML_BYTES);
      const jsMatch = html.match(/\/assets\/index~[A-Za-z0-9_-]+\.js/);
      if (!jsMatch) return null;
      const jsResp = await fetch(`https://music.apple.com${jsMatch[0]}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: ctrl.signal,
      });
      if (!jsResp.ok) return null;
      const jsText = await jsResp.text();
      const jwtMatch = jsText.match(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/);
      if (!jwtMatch) return null;
      cachedAppleDevToken = {
        token: jwtMatch[0],
        expiresAt: Date.now() + 1000 * 60 * 60 * 6,
      };
      return jwtMatch[0];
    } catch {
      return null;
    } finally {
      clearTimeout(tid);
    }
  }

  async function fetchAppleMotionByAlbumId(
    albumId: string,
    country = 'us'
  ): Promise<{ url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null> {
    if (!/^\d{4,16}$/.test(albumId)) return null;
    const cacheKey = `amp:${country}:${albumId}`;
    const cached = appleMotionAlbumCache.get(cacheKey);
    if (cached) {
      return cached.url
        ? { url: cached.url, aspect: cached.aspect || 'tall', posterUrl: cached.posterUrl }
        : null;
    }
    const token = await getAppleMusicDeveloperToken();
    if (!token) return null;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 2600);
    try {
      const resp = await fetch(
        `https://amp-api.music.apple.com/v1/catalog/${country}/albums/${albumId}?extend=editorialVideo`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Origin: 'https://music.apple.com',
            Referer: 'https://music.apple.com/',
            Accept: 'application/json',
          },
          signal: ctrl.signal,
        }
      );
      if (!resp.ok) {
        if (resp.status === 404 || resp.status === 410) appleMotionAlbumCache.set(cacheKey, {});
        return null;
      }
      const data = (await resp.json()) as {
        data?: Array<{ attributes?: { editorialVideo?: unknown } }>;
      };
      const extracted = extractAppleMotionFromEditorialVideo(data?.data?.[0]?.attributes?.editorialVideo);
      if (extracted) {
        appleMotionAlbumCache.set(cacheKey, extracted);
        return extracted;
      }
      appleMotionAlbumCache.set(cacheKey, {});
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(tid);
    }
  }

  async function fetchAppleAlbumMotion(
    albumUrl: string
  ): Promise<{ url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null> {
    const idMatch = albumUrl.match(/\/([a-z]{2})\/album\/(?:[^/]+\/)?(\d+)/i);
    if (idMatch) {
      const ampHit = await fetchAppleMotionByAlbumId(idMatch[2], idMatch[1].toLowerCase());
      if (ampHit) return ampHit;
    }

    const cachedAlb = appleMotionAlbumCache.get(albumUrl);
    if (cachedAlb) {
      return cachedAlb.url
        ? { url: cachedAlb.url, aspect: cachedAlb.aspect || 'tall', posterUrl: cachedAlb.posterUrl }
        : null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    try {
      const resp = await fetch(albumUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html',
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      // Defense-in-depth: ensure redirects stay on music.apple.com
      if (resp.url && !resp.url.startsWith('https://music.apple.com/')) {
        return null;
      }
      if (!resp.ok) {
        if (resp.status === 404 || resp.status === 410) {
          appleMotionAlbumCache.set(albumUrl, {});
        }
        return null;
      }
      const contentLen = Number(resp.headers.get('content-length') || 0);
      if (contentLen > MAX_APPLE_HTML_BYTES) {
        return null;
      }
      const html = (await resp.text()).slice(0, MAX_APPLE_HTML_BYTES);
      const extracted = extractAppleMotionFromHtml(html);
      if (extracted) {
        appleMotionAlbumCache.set(albumUrl, extracted);
        return extracted;
      }
      appleMotionAlbumCache.set(albumUrl, {});
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookupAppleMotionArtwork(
    trackTitle: string,
    trackArtist: string,
    trackAlbum: string
  ): Promise<{ result: { url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null; failed: boolean }> {
    const cleanTitle = cleanAppleSearchTitle(trackTitle);
    const cleanArtist = trackArtist.split(/[,&]/)[0]?.trim() || '';
    if (!cleanTitle && !cleanArtist) return { result: null, failed: false };

    const pickFromUrls = async (urls: string[]) => {
      if (urls.length === 0) return null;
      const checks = await Promise.all(urls.slice(0, 3).map((u) => fetchAppleAlbumMotion(u)));
      const hits = checks.filter(
        (c): c is { url: string; aspect: 'tall' | 'square'; posterUrl?: string } => c !== null
      );
      return hits.find((h) => h.aspect === 'tall') || hits[0] || null;
    };

    let failed = false;
    let songUrls: string[] = [];
    const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ').slice(0, 100);
    for (const country of ['US', 'GB', 'SE'] as const) {
      try {
        const songResp = await fetchJsonWithTimeout(
          `${ITUNES_API_BASE}?term=${encodeURIComponent(term)}&entity=song&limit=8&country=${country}`,
          country === 'US' ? 2800 : 2000
        );
        if (songResp.ok) {
          const list = ((songResp.data as { results?: Array<{ collectionViewUrl?: string; artistName?: string; trackName?: string; collectionName?: string }> })?.results) ?? [];
          songUrls = rankAppleAlbumUrls(list, cleanArtist, cleanTitle, false, 3, trackAlbum);
          if (songUrls.length > 0) {
            failed = false;
            break;
          }
        } else {
          failed = true;
        }
      } catch {
        failed = true;
      }
    }

    const songHit = await pickFromUrls(songUrls);
    if (songHit) return { result: songHit, failed: false };

    // Fallback: search album entity directly ONLY when album matches target album or title
    if (trackAlbum) {
      try {
        const albTerm = [cleanArtist, trackAlbum].filter(Boolean).join(' ').slice(0, 100);
        const albResp = await fetchJsonWithTimeout(
          `${ITUNES_API_BASE}?term=${encodeURIComponent(albTerm)}&entity=album&limit=5&country=US`,
          2800
        );
        if (albResp.ok) {
          const list = ((albResp.data as { results?: Array<{ collectionViewUrl?: string; artistName?: string; collectionName?: string }> })?.results) ?? [];
          const albUrls = rankAppleAlbumUrls(list, cleanArtist, cleanTitle, true, 2, trackAlbum).filter(
            (u) => !songUrls.includes(u)
          );
          const albHit = await pickFromUrls(albUrls);
          if (albHit) return { result: albHit, failed: false };
        } else {
          failed = true;
        }
      } catch {
        failed = true;
      }
    }

    return { result: null, failed };
  }

  const SPOTIFY_WEB_PLAYER_CLIENT_ID = 'd8a5ed958d274c2e8ee717e6a4b0971d';
  const SPOTIFY_PATHFINDER_URL = 'https://api-partner.spotify.com/pathfinder/v2/query';
  const SPOTIFY_SPCLIENT_CANVAS_URL = 'https://spclient.wg.spotify.com/canvaz-cache/v0/canvases';
  const SPOTIFY_CANVAS_QUERY_HASH = '575138ab27cd5c1b3e54da54d0a7cc8d85485402de26340c2145f0f6bb5e7a9f';
  const SPOTIFY_SEARCH_TRACKS_HASH = 'bc1ca2fcd0ba1013a0fc88e6cc4f190af501851e3dafd3e1ef85840297694428';
  const spotifyTrackUriCache = new TtlCache<string[]>(1000 * 60 * 60 * 12, 400);
  let cachedSpotifyClientToken: { token: string; expiresAt: number } | null = null;

  async function getSpotifyClientToken(): Promise<string | null> {
    if (cachedSpotifyClientToken && Date.now() < cachedSpotifyClientToken.expiresAt) {
      return cachedSpotifyClientToken.token;
    }
    const timer = new AbortController();
    const tid = setTimeout(() => timer.abort(), 3500);
    try {
      const resp = await fetch('https://clienttoken.spotify.com/v1/clienttoken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_data: {
            client_version: '1.2.52.442.g0e0e9e9c',
            client_id: SPOTIFY_WEB_PLAYER_CLIENT_ID,
            js_sdk_data: {
              device_brand: 'unknown',
              device_model: 'unknown',
              os: 'windows',
              os_version: 'NT 10.0',
              device_id: crypto.randomUUID(),
              device_type: 'computer',
            },
          },
        }),
        signal: timer.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        granted_token?: { token?: string; expires_after_seconds?: number };
      };
      const token = data?.granted_token?.token;
      if (!token || typeof token !== 'string') return null;
      const ttlMs = Math.max(60, (data.granted_token?.expires_after_seconds ?? 3600) - 60) * 1000;
      cachedSpotifyClientToken = { token, expiresAt: Date.now() + ttlMs };
      return token;
    } catch {
      return null;
    } finally {
      clearTimeout(tid);
    }
  }

  const SPOTIFY_SECRET_DICT_URLS = [
    'https://raw.githubusercontent.com/CycloneAddons/spotify-token-generator/main/secrets/secretDict.json',
    'https://raw.githubusercontent.com/xyloflake/spot-secrets-go/main/secrets/secretDict.json',
  ] as const;

  async function getSpotifyTotpSecrets(): Promise<Array<{ ver: string; bytes: number[] }>> {
    if (cachedSpotifyTotpSecrets && Date.now() < cachedSpotifyTotpSecrets.expiresAt) {
      return cachedSpotifyTotpSecrets.entries;
    }
    for (const secretUrl of SPOTIFY_SECRET_DICT_URLS) {
      try {
        const resp = await fetchJsonWithTimeout(secretUrl, 3200);
        if (!resp.ok || !resp.data || typeof resp.data !== 'object') continue;
        const dict = resp.data as Record<string, unknown>;
        const entries = Object.entries(dict)
          .filter(([, v]) => Array.isArray(v) && v.length > 0 && v.every((n) => typeof n === 'number'))
          .sort((a, b) => Number(b[0]) - Number(a[0]))
          .map(([ver, bytes]) => ({ ver, bytes: bytes as number[] }));
        if (entries.length === 0) continue;
        cachedSpotifyTotpSecrets = { entries, expiresAt: Date.now() + 1000 * 60 * 60 * 6 };
        return entries;
      } catch {
        // Try backup secret mirror
      }
    }
    return [];
  }

  async function requestSpotifyWebPlayerToken(
    spDc?: string | null
  ): Promise<{ accessToken: string; expiresAt: number; isAnonymous: boolean } | null> {
    const secrets = await getSpotifyTotpSecrets();
    if (secrets.length === 0) return null;

    let serverTimeSec = Math.floor(Date.now() / 1000);
    try {
      const timeResp = await fetchJsonWithTimeout('https://open.spotify.com/api/server-time', 2500);
      const rawTime = (timeResp.data as { serverTime?: unknown })?.serverTime;
      if (timeResp.ok && typeof rawTime === 'number' && Number.isFinite(rawTime)) {
        serverTimeSec = Math.floor(rawTime);
      }
    } catch {
      // Fall back to local clock
    }
    const serverTimeMs = serverTimeSec * 1000;
    const clientTimeSec = Math.floor(Date.now() / 1000);

    // Try newest secret versions first so an expired intermediate version never blocks exchange
    const reasons: ReadonlyArray<'init' | 'transport'> = spDc ? ['init', 'transport'] : ['init'];
    let sawTotpReject = false;
    let sawAnonWhenAuthed = false;
    for (const secret of secrets.slice(0, 3)) {
      const totp = generateSpotifyTotp(secret.bytes, serverTimeMs);
      for (const reason of reasons) {
        const tokenUrl =
          `https://open.spotify.com/api/token?reason=${reason}&productType=web-player` +
          `&totp=${totp}&totpServer=${totp}&totpVer=${encodeURIComponent(secret.ver)}` +
          `&sTime=${serverTimeSec}&cTime=${clientTimeSec}`;
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 3500);
        try {
          const headers: Record<string, string> = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'application/json',
            Origin: 'https://open.spotify.com',
            Referer: 'https://open.spotify.com/',
            'App-Platform': 'WebPlayer',
          };
          if (spDc) {
            headers.Cookie = `sp_dc=${spDc}`;
          }
          const resp = await fetch(tokenUrl, { headers, signal: ctrl.signal });
          if (resp.status === 400 || resp.status === 403) {
            sawTotpReject = true;
            // Expired/rejected TOTP version; break reason loop and try next version in dict
            break;
          }
          if (!resp.ok) {
            if (spDc) spotifyCanvasLastErrorKind = 'network';
            return null;
          }
          const json = (await resp.json()) as {
            accessToken?: string;
            accessTokenExpirationTimestampMs?: number;
            isAnonymous?: boolean;
          };
          if (!json?.accessToken || typeof json.accessToken !== 'string') {
            if (spDc) spotifyCanvasLastErrorKind = 'network';
            return null;
          }
          if (spDc && json.isAnonymous) {
            sawAnonWhenAuthed = true;
            // Try reason=transport next before failing
            continue;
          }
          const expiresAt = Math.min(
            json.accessTokenExpirationTimestampMs
              ? json.accessTokenExpirationTimestampMs - 30_000
              : Date.now() + 1800_000,
            Date.now() + 1800_000
          );
          if (spDc) spotifyCanvasLastErrorKind = 'none';
          return {
            accessToken: json.accessToken,
            expiresAt,
            isAnonymous: Boolean(json.isAnonymous),
          };
        } catch {
          if (spDc) spotifyCanvasLastErrorKind = 'network';
          return null;
        } finally {
          clearTimeout(tid);
        }
      }
    }
    if (spDc) {
      spotifyCanvasLastErrorKind = sawAnonWhenAuthed
        ? 'cookie_expired_or_anon'
        : sawTotpReject
        ? 'totp_rejected'
        : 'network';
    }
    return null;
  }

  async function getSpotifyUserAccessTokenFromSpDc(spDc: string): Promise<string | null> {
    const cleanSpDc = spDc.trim().replace(/^sp_dc=/i, '').split(';')[0].trim();
    if (!cleanSpDc) return null;
    const fp = crypto.createHash('sha256').update(cleanSpDc).digest('hex').slice(0, 16);
    if (
      cachedSpotifyUserToken &&
      cachedSpotifyUserToken.fp === fp &&
      Date.now() < cachedSpotifyUserToken.expiresAt
    ) {
      return cachedSpotifyUserToken.token;
    }
    const tokenRes = await requestSpotifyWebPlayerToken(cleanSpDc);
    if (!tokenRes || tokenRes.isAnonymous) return null;
    cachedSpotifyUserToken = {
      token: tokenRes.accessToken,
      fp,
      expiresAt: tokenRes.expiresAt,
    };
    return tokenRes.accessToken;
  }

  async function getSpotifyAnonymousToken(): Promise<string | null> {
    if (cachedSpotifyAnonToken && Date.now() < cachedSpotifyAnonToken.expiresAt) {
      return cachedSpotifyAnonToken.token;
    }
    const tokenRes = await requestSpotifyWebPlayerToken(null);
    if (!tokenRes) return null;
    cachedSpotifyAnonToken = {
      token: tokenRes.accessToken,
      expiresAt: tokenRes.expiresAt,
    };
    return tokenRes.accessToken;
  }

  async function getSpotifyCanvasArchive(): Promise<SpotifyCanvasArchiveIndex | null> {
    if (cachedSpotifyCanvasArchive && Date.now() < cachedSpotifyCanvasArchive.expiresAt) {
      return cachedSpotifyCanvasArchive.index;
    }
    try {
      const resp = await fetchJsonWithTimeout(
        'https://raw.githubusercontent.com/kywagaha/spotify-canvases/main/canvases.json',
        3000
      );
      if (!resp.ok) return null;
      const index = parseSpotifyCanvasArchive(resp.data);
      cachedSpotifyCanvasArchive = { index, expiresAt: Date.now() + 1000 * 60 * 60 * 24 };
      return index;
    } catch {
      return null;
    }
  }

  async function searchSpotifyTrackUrisPathfinder(
    accessToken: string,
    clientToken: string,
    title: string,
    artist: string
  ): Promise<string[]> {
    const cleanTitle = cleanAppleSearchTitle(title) || title;
    const cleanArtist = artist.split(/[,&]/)[0]?.trim() || artist;
    if (!cleanTitle) return [];
    const cacheKey = `${cleanArtist.toLowerCase()}::${title.toLowerCase().trim()}`;
    const cached = spotifyTrackUriCache.get(cacheKey);
    if (cached) return cached;

    const searchTerm = [cleanArtist, cleanTitle].filter(Boolean).join(' ').slice(0, 100);
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 2800);
    try {
      const resp = await fetch(SPOTIFY_PATHFINDER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'client-token': clientToken,
        },
        body: JSON.stringify({
          operationName: 'searchTracks',
          variables: {
            searchTerm,
            offset: 0,
            limit: 8,
            numberOfTopResults: 3,
            includeAudiobooks: false,
          },
          extensions: {
            persistedQuery: {
              version: 1,
              sha256Hash: SPOTIFY_SEARCH_TRACKS_HASH,
            },
          },
        }),
        signal: ctrl.signal,
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        data?: { searchV2?: { tracksV2?: { items?: unknown[] } } };
      };
      const items = json?.data?.searchV2?.tracksV2?.items ?? [];
      const uris = pickMatchingSpotifyTrackUris(items, artist, title, 4);
      if (uris.length > 0) spotifyTrackUriCache.set(cacheKey, uris);
      return uris;
    } catch {
      return [];
    } finally {
      clearTimeout(tid);
    }
  }

  async function fetchSpotifyCanvasForUris(
    accessToken: string,
    clientToken: string | null,
    trackUris: ReadonlyArray<string>
  ): Promise<{ url: string; uri?: string } | null> {
    const uniqueUris = Array.from(new Set(trackUris.filter(Boolean))).slice(0, 4);
    if (uniqueUris.length === 0) return null;

    // Batch all candidate editions into one official spclient canvaz-cache protobuf POST
    const spCtrl = new AbortController();
    const spTid = setTimeout(() => spCtrl.abort(), 3200);
    try {
      const bodyBytes = encodeSpotifyCanvasRequest(uniqueUris);
      const spHeaders: Record<string, string> = {
        Accept: 'application/protobuf',
        'Content-Type': 'application/x-protobuf',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'Spotify/8.9.76 iOS/17.5 (iPhone15,2)',
      };
      if (clientToken) {
        spHeaders['client-token'] = clientToken;
      }
      const spResp = await fetch(SPOTIFY_SPCLIENT_CANVAS_URL, {
        method: 'POST',
        headers: spHeaders,
        body: Buffer.from(bodyBytes),
        signal: spCtrl.signal,
      });
      if (spResp.status === 401) {
        cachedSpotifyUserToken = null;
      } else if (spResp.ok) {
        const buf = new Uint8Array(await spResp.arrayBuffer());
        const decoded = decodeSpotifyCanvasResponse(buf, uniqueUris);
        if (decoded) return decoded;
      }
    } catch {
      // Fall through to Pathfinder
    } finally {
      clearTimeout(spTid);
    }

    if (clientToken) {
      for (const trackUri of uniqueUris.slice(0, 2)) {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 2400);
        try {
          const resp = await fetch(SPOTIFY_PATHFINDER_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${accessToken}`,
              'client-token': clientToken,
              'App-Platform': 'WebPlayer',
              Origin: 'https://open.spotify.com',
              Referer: 'https://open.spotify.com/',
            },
            body: JSON.stringify({
              operationName: 'canvas',
              variables: { trackUri },
              extensions: {
                persistedQuery: {
                  version: 1,
                  sha256Hash: SPOTIFY_CANVAS_QUERY_HASH,
                },
              },
            }),
            signal: controller.signal,
          });
          if (resp.status === 401) {
            cachedSpotifyUserToken = null;
            break;
          } else if (resp.ok) {
            const json = (await resp.json()) as {
              data?: { trackUnion?: { canvas?: { url?: string; uri?: string } } };
            };
            const canvas = json?.data?.trackUnion?.canvas;
            if (canvas?.url && isAllowedSpotifyCanvasUrl(canvas.url)) {
              return {
                url: canvas.url.trim(),
                uri:
                  typeof canvas.uri === 'string' && canvas.uri.startsWith('spotify:canvas:')
                    ? canvas.uri.trim()
                    : undefined,
              };
            }
          }
        } catch {
          // Optional fallback below
        } finally {
          clearTimeout(tid);
        }
      }
    }

    return null;
  }

  /**
   * Fetch an official Spotify Canvas looping .mp4 via:
   * 1) spclient protobuf / Pathfinder GraphQL (using SPOTIFY_SP_DC TOTP exchange or SPOTIFY_ACCESS_TOKEN)
   *    — batches up to 4 candidate track editions (explicit/clean/single/album) in one spclient call.
   * 2) Keyless community Canvas archive fallback (matches by exact URI or artist + title).
   *    When no URI is provided, resolves a candidate URI via anonymous Pathfinder search so archive URI hits work too.
   */
  async function lookupSpotifyCanvas(
    trackUri: string,
    title: string,
    artist: string
  ): Promise<{ url: string; uri?: string } | null> {
    const spDc = getSecret('SPOTIFY_SP_DC');
    const explicitToken = getSecret('SPOTIFY_ACCESS_TOKEN');
    const hasUserAuth = Boolean(explicitToken || spDc);

    const [accessToken, clientToken] = hasUserAuth
      ? await Promise.all([
          explicitToken ? Promise.resolve(explicitToken) : getSpotifyUserAccessTokenFromSpDc(spDc),
          getSpotifyClientToken(),
        ])
      : [null, null];

    let resolvedTrackUri = trackUri;
    if (accessToken) {
      const candidateUris: string[] = [];
      if (trackUri) candidateUris.push(trackUri);

      if (clientToken && title) {
        const searched = await searchSpotifyTrackUrisPathfinder(accessToken, clientToken, title, artist);
        if (!resolvedTrackUri && searched[0]) resolvedTrackUri = searched[0];
        for (const uri of searched) {
          if (!candidateUris.includes(uri)) candidateUris.push(uri);
        }
      }

      if (candidateUris.length > 0) {
        const hit = await fetchSpotifyCanvasForUris(accessToken, clientToken, candidateUris);
        if (hit) return hit;
      }
    }

    // Keyless archive fallback for known Spotify Canvas tracks
    const archive = await getSpotifyCanvasArchive();
    const directArchiveHit = matchSpotifyCanvasArchive(archive, {
      spotifyUri: resolvedTrackUri,
      title,
      artist,
    });
    if (directArchiveHit) return directArchiveHit;

    // If artist/title missed and we have no Spotify URI yet, try anonymous Pathfinder search to match archive by URI
    if (archive && !resolvedTrackUri && title && artist) {
      const [anonToken, anonClientToken] = await Promise.all([
        getSpotifyAnonymousToken(),
        getSpotifyClientToken(),
      ]);
      if (anonToken && anonClientToken) {
        const searched = await searchSpotifyTrackUrisPathfinder(anonToken, anonClientToken, title, artist);
        for (const uri of searched.slice(0, 2)) {
          const uriHit = matchSpotifyCanvasArchive(archive, { spotifyUri: uri, title, artist });
          if (uriHit) return uriHit;
        }
      }
    }
    return null;
  }

  // Non-blocking startup warm-up for Spotify Canvas auth helpers (zero secrets logged)
  setTimeout(() => {
    void (async () => {
      try {
        const spDc = getSecret('SPOTIFY_SP_DC');
        await Promise.all([
          getSpotifyCanvasArchive(),
          getSpotifyTotpSecrets(),
          getSpotifyClientToken(),
          ...(spDc ? [getSpotifyUserAccessTokenFromSpDc(spDc)] : []),
        ]);
      } catch {
        // Optional startup warmup
      }
    })();
  }, 800).unref();

  async function lookupDailymotionClip(
    trackTitle: string,
    trackArtist: string,
    durationSec: number
  ): Promise<string | null> {
    const cleanTitle = cleanAppleSearchTitle(trackTitle);
    const cleanArtist = trackArtist.split(/[,&]/)[0]?.trim() || '';
    if (!cleanTitle || !cleanArtist) return null;

    const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}`;
    const cached = dailymotionClipCache.get(cacheKey);
    if (cached) return cached.hlsUrl || null;

    try {
      const q = `${cleanArtist} ${cleanTitle}`.slice(0, 90);
      const searchResp = await fetchJsonWithTimeout(
        `https://api.dailymotion.com/videos?search=${encodeURIComponent(q)}&fields=id,title,duration,owner.screenname,verified&limit=8`,
        2200
      );
      if (!searchResp.ok) return null;
      const list = ((searchResp.data as { list?: Array<Record<string, unknown>> })?.list) ?? [];
      const dmId = pickDailymotionVideoId(list, cleanArtist, cleanTitle, durationSec);
      if (!dmId) {
        dailymotionClipCache.set(cacheKey, {});
        return null;
      }

      const metaResp = await fetchJsonWithTimeout(
        `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(dmId)}`,
        2200
      );
      if (!metaResp.ok) return null;
      const autoList = (metaResp.data as { qualities?: { auto?: Array<{ url?: string }> } })?.qualities?.auto;
      const rawM3u8 = autoList?.[0]?.url;
      if (!isAllowedDailymotionHostUrl(rawM3u8)) {
        dailymotionClipCache.set(cacheKey, {});
        return null;
      }
      const proxyUrl = `/api/canvas/hls-proxy?url=${encodeURIComponent(rawM3u8.trim())}`;
      dailymotionClipCache.set(cacheKey, { hlsUrl: proxyUrl });
      return proxyUrl;
    } catch {
      return null;
    }
  }

  app.get('/api/canvas/hls-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!isAllowedDailymotionHostUrl(rawUrl)) {
      res.status(400).end();
      return;
    }

    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 7000);
    try {
      const upstream = await fetch(rawUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
          Referer: 'https://www.dailymotion.com/',
        },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (upstream.url && !isAllowedDailymotionHostUrl(upstream.url)) {
        res.status(502).end();
        return;
      }
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).end();
        return;
      }

      const finalUrl = upstream.url || rawUrl;
      const pathname = new URL(finalUrl).pathname.toLowerCase();
      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      const isPlaylist = pathname.endsWith('.m3u8') || rawCt.includes('mpegurl');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (isPlaylist) {
        const text = (await upstream.text()).slice(0, 512_000);
        const rewritten = rewriteHlsPlaylistUrls(text, finalUrl, '/api/canvas/hls-proxy?url=');
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=180');
        res.send(rewritten);
        return;
      }

      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > 12_000_000) {
        res.status(413).end();
        return;
      }

      const ct = sanitizeMimeHeader(rawCt || 'video/mp2t', 'video/mp2t');
      res.setHeader('Content-Type', ct);
      if (contentLen > 0) res.setHeader('Content-Length', String(contentLen));
      res.setHeader('Cache-Control', 'public, max-age=300');

      const arr = new Uint8Array(await upstream.arrayBuffer());
      res.end(Buffer.from(arr));
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    } finally {
      clearTimeout(tid);
    }
  });

  async function fetchAppleMusicVideoPagePreview(
    pageUrl: string
  ): Promise<{ url: string; posterUrl?: string } | null> {
    if (!/^https:\/\/music\.apple\.com\/[a-z]{2}\/music-video\//.test(pageUrl)) return null;
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 1900);
    try {
      const resp = await fetch(pageUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Vesper/1.0)' },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const html = await resp.text();
      return extractAppleMusicVideoPreviewFromHtml(html);
    } catch {
      return null;
    } finally {
      clearTimeout(tid);
    }
  }

  async function lookupAppleMusicVideoPreview(
    trackTitle: string,
    trackArtist: string
  ): Promise<{ url: string; posterUrl?: string } | null> {
    const cleanTitle = cleanAppleSearchTitle(trackTitle);
    const cleanArtist = trackArtist.split(/[,&]/)[0]?.trim() || '';
    if (!cleanTitle) return null;
    const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ').slice(0, 100);
    const wantsLive = /\b(live|acoustic|remix)\b/i.test(cleanTitle);

    let list: Array<{
      artistName?: string;
      trackName?: string;
      previewUrl?: string;
      trackViewUrl?: string;
      artworkUrl100?: string;
    }> = [];
    for (const country of ['US', 'GB', 'FR'] as const) {
      try {
        const resp = await fetchJsonWithTimeout(
          `${ITUNES_API_BASE}?term=${encodeURIComponent(term)}&entity=musicVideo&limit=10&country=${country}`,
          country === 'US' ? 3200 : 2200
        );
        if (resp.ok) {
          const next =
            ((resp.data as {
              results?: typeof list;
            })?.results) ?? [];
          if (next.length > 0) {
            list = next;
            break;
          }
        }
      } catch {
        // Try next storefront
      }
    }

    // 1. Prefer official studio MV page URLs (fixes Starboy, Die For You, I Feel It Coming, Timeless
    //    where iTunes Search omits previewUrl or ranks a live TV performance above the official MV).
    const studioPageUrls = rankAppleMusicVideoPageUrls(list, cleanArtist, cleanTitle, 2);
    if (studioPageUrls.length > 0) {
      const hits = await Promise.all(studioPageUrls.map((u) => fetchAppleMusicVideoPagePreview(u)));
      const studioHit = hits.find((h) => h !== null);
      if (studioHit) return studioHit;
    }

    // 2. Direct previewUrl returned by iTunes Search API
    const directHit = pickAppleMusicVideoPreview(list, cleanArtist, cleanTitle);
    if (directHit) return directHit;

    // 3. Fallback: scrape music.apple.com/us/search HTML for music-video links (finds international/new MVs)
    const searchController = new AbortController();
    const searchTid = setTimeout(() => searchController.abort(), 2000);
    try {
      const searchResp = await fetch(
        `https://music.apple.com/us/search?term=${encodeURIComponent(term)}`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Vesper/1.0)' },
          signal: searchController.signal,
        }
      );
      if (searchResp.ok) {
        const html = await searchResp.text();
        const webMvUrls = extractAppleMusicVideoPageUrlsFromSearchHtml(html, cleanTitle, 2).filter(
          (u) => wantsLive || !/victorias-secret|live-at|live-from/i.test(u)
        );
        if (webMvUrls.length > 0) {
          const hits = await Promise.all(webMvUrls.map((u) => fetchAppleMusicVideoPagePreview(u)));
          const hit = hits.find((h) => h !== null);
          if (hit) return hit;
        }
      }
    } catch {
      // Optional web fallback
    } finally {
      clearTimeout(searchTid);
    }

    return null;
  }

  function scoreCanvasCandidateServer(
    trackTitle: string,
    trackArtist: string,
    targetDurationSec: number,
    cand: { videoId: string; title: string; channel: string; durationSec: number }
  ): { score: number; kind: 'music_video' | 'visualizer' | 'canvas' | 'live' | 'video' } {
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(cand.videoId)) return { score: -999, kind: 'video' };
    const dur = Number.isFinite(cand.durationSec) ? cand.durationSec : 0;
    if (dur > 0 && (dur < 20 || dur > 540)) return { score: -500, kind: 'video' };

    const rawTitle = cand.title.toLowerCase();
    const rawChannel = cand.channel.toLowerCase();
    let score = 0;
    let kind: 'music_video' | 'visualizer' | 'canvas' | 'live' | 'video' = 'video';

    if (/\b(official\s*canvas|canvas\s*loop|spotify\s*canvas)\b/.test(rawTitle)) {
      score += 70;
      kind = 'canvas';
    } else if (
      /\b(official\s*(?:music\s*)?video|music\s*video|clip\s*officiel|clip\s*vid[eé]o|vid[eé]o\s*officielle|video\s*oficial|videoclip\s*oficial|clipe\s*oficial|offizielles\s*video|video\s*ufficiale|\bmv\b|\bm\/v\b)\b/.test(
        rawTitle
      )
    ) {
      score += 56;
      kind = 'music_video';
    } else if (/\b(official\s*visuali[sz]er|visuali[sz]er|visual\s*video|loop(?:ing)?\s*visual)\b/.test(rawTitle)) {
      score += 52;
      kind = 'visualizer';
    } else if (/\b(live\s*session|live\s*performance|colors\s*show|tiny\s*desk|vevo\s*live)\b/.test(rawTitle)) {
      score += 24;
      kind = 'live';
    }

    if (/vevo|official/.test(rawChannel)) score += 18;
    if (/\s*-\s*topic$/.test(rawChannel)) score -= 48;
    if (/\b(official\s*audio|audio\s*only|static\s*audio)\b/.test(rawTitle) && kind === 'video') score -= 36;
    if (/\b(lyric(?:s)?\s*video|official\s*lyric|with\s*lyrics|lyrics\s*on\s*screen|on\s*screen\s*lyrics|lyrics|karaoke|instrumental|tutorial|reaction|review|behind\s*the\s*scenes|interview|podcast|piano\s*cover|guitar\s*cover|drum\s*cover|nightcore|8d\s*audio|bass\s*boosted|1\s*hour|loop\s*1\s*hour|sub\s*espa[nñ]ol|subtitulad[oa]|legendado|tradu[cç][aã]o|traducida|letra|paroles|version\s*skyrock|eng\s*sub)\b/.test(rawTitle)) {
      score -= 48;
    }
    const wantsAltVariant = /\b(remix|slowed|reverb|sped\s*up|mashup|bootleg)\b/i.test(trackTitle);
    if (!wantsAltVariant && /\b(remix|slowed|reverb|sped\s*up|mashup|bootleg)\b/.test(rawTitle)) {
      score -= 72;
    }

    const tok = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !['feat', 'ft', 'the', 'and', 'with', 'slowed', 'reverb', 'sped', 'up'].includes(w));

    const tTokens = tok(trackTitle);
    const aTokens = tok(trackArtist);
    const hayTitle = rawTitle.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const hayBoth = `${hayTitle} ${rawChannel.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`;

    if (tTokens.length > 0) {
      const ratio = tTokens.filter((t) => hayTitle.includes(t)).length / tTokens.length;
      if (ratio >= 0.99) score += 32;
      else if (ratio >= 0.6) score += 18;
      else if (ratio === 0) score -= 60;
    }
    if (aTokens.length > 0) {
      const ratio = aTokens.filter((a) => hayBoth.includes(a)).length / aTokens.length;
      if (ratio >= 0.6) score += 26;
      else if (ratio > 0) score += 12;
      else score -= 35;
    }
    if (dur > 0 && targetDurationSec >= 45) {
      const diff = Math.abs(dur - targetDurationSec);
      if (diff <= 15) score += 12;
      else if (diff <= 45) score += 6;
      else if (diff > 150) score -= 18;
    }
    return { score, kind };
  }

  app.get('/api/canvas/lookup', async (req: Request, res: Response) => {
    const title = sanitizeQuery(req.query.title);
    const artist = sanitizeQuery(req.query.artist);
    const rawAlbum = sanitizeQuery(req.query.album);
    const album = /^(single|unknown|unknown\s*album|youtube|youtube\s*music|va|various\s*artists)$/i.test(rawAlbum.trim())
      ? ''
      : rawAlbum;
    const q = sanitizeQuery(req.query.q) || [artist, title, 'official video'].filter(Boolean).join(' ');
    const mood = sanitizeQuery(req.query.mood) || 'abstract dark moody light waves';
    const rawDuration = Number(req.query.durationSec);
    const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(900, Math.round(rawDuration)) : 180;
    const hintVideoId = typeof req.query.hintVideoId === 'string' && /^[a-zA-Z0-9_-]{6,20}$/.test(req.query.hintVideoId.trim())
      ? req.query.hintVideoId.trim()
      : '';
    const spotifyUri = extractSpotifyTrackUri(req.query.spotifyUri) || '';

    if (!title && !q) {
      res.json({ candidates: [] });
      return;
    }

    const hasSpotifyAuth = Boolean(getSecret('SPOTIFY_SP_DC') || getSecret('SPOTIFY_ACCESS_TOKEN'));
    const cacheKey = `${artist.toLowerCase().trim()}::${title.toLowerCase().trim()}${spotifyUri ? `::${spotifyUri}` : ''}${hasSpotifyAuth ? '::sp' : '::anon'}`;
    const cached = canvasLookupCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const cachedMiss = canvasMissCache.get(cacheKey);
    if (cachedMiss) {
      res.json({ ...cachedMiss, cached: true });
      return;
    }

    const withCap = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      new Promise<T>((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            resolve(fallback);
          }
        }, ms);
        promise.then(
          (val) => {
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve(val);
            }
          },
          () => {
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve(fallback);
            }
          }
        );
      });

    const spotifyCanvasPromise = withCap(
      lookupSpotifyCanvas(spotifyUri, title, artist),
      hasSpotifyAuth ? 4000 : 2600,
      null
    );
    const applePromise = withCap(lookupAppleMotionArtwork(title, artist, album), 3200, {
      result: null,
      failed: true,
    });
    const appleVideoPromise = withCap(lookupAppleMusicVideoPreview(title, artist), 3000, null);
    const dailymotionPromise = withCap(lookupDailymotionClip(title, artist, durationSec), 2400, null);

    const youtubeWork = (async () => {
      const seen = new Set<string>();
      const candidates: Array<{
        videoId: string;
        title: string;
        channel: string;
        durationSec: number;
        thumbnailUrl?: string;
        score: number;
        kind: 'music_video' | 'visualizer' | 'canvas' | 'live' | 'video';
      }> = [];

      const addCandidate = (
        videoId: string,
        candTitle: string,
        channel: string,
        candDur: number,
        thumb?: string
      ) => {
        if (!videoId || seen.has(videoId) || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return;
        seen.add(videoId);
        const scored = scoreCanvasCandidateServer(title, artist, durationSec, {
          videoId,
          title: candTitle,
          channel,
          durationSec: candDur,
        });
        if (scored.score < -20) return;
        candidates.push({
          videoId,
          title: candTitle.slice(0, 140),
          channel: channel.slice(0, 90),
          durationSec: candDur,
          thumbnailUrl: safeHttpsUrl(thumb) || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`,
          score: scored.score,
          kind: scored.kind,
        });
      };

      if (Date.now() >= innertubeCooldownUntil) {
        try {
          const yt = await getInnertube();
          const searches = [
            () => yt.music.search(q, { type: 'video' }),
            () => yt.search(q, { type: 'video' }),
          ];

          for (const run of searches) {
            if (candidates.length >= 6 && candidates.some((c) => c.kind === 'music_video' || c.kind === 'visualizer')) {
              break;
            }
            try {
              const result = await run();
              const ytMusicShelves = (result as { contents?: unknown[] }).contents;
              if (Array.isArray(ytMusicShelves)) {
                for (const shelf of ytMusicShelves) {
                  const contents = (shelf as { contents?: unknown[] })?.contents;
                  if (!Array.isArray(contents)) continue;
                  for (const raw of contents.slice(0, 8)) {
                    const entry = raw as {
                      id?: string;
                      title?: string;
                      artists?: Array<{ name?: string }>;
                      author?: { name?: string };
                      duration?: { seconds?: number; text?: string };
                      thumbnail?: { contents?: Array<{ url?: string; width?: number }> };
                    };
                    const vid = String(entry?.id || '').trim();
                    const vTitle = String(entry?.title || '').trim();
                    const vChannel =
                      entry.artists?.map((a) => String(a?.name || '').trim()).filter(Boolean).join(', ') ||
                      String(entry.author?.name || '').trim();
                    const vDur = Math.round(Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0));
                    const thumbs = Array.isArray(entry.thumbnail?.contents) ? entry.thumbnail.contents : [];
                    const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
                    addCandidate(vid, vTitle, vChannel, vDur, upgradeYouTubeMusicThumb(bestThumb));
                  }
                }
              }
              const ytVideos = (result as { videos?: unknown[] }).videos;
              if (Array.isArray(ytVideos)) {
                for (const raw of ytVideos.slice(0, 8)) {
                  const entry = raw as {
                    id?: string;
                    title?: { toString(): string } | string;
                    author?: { name?: string };
                    duration?: { seconds?: number; text?: string };
                    thumbnails?: Array<{ url?: string; width?: number }>;
                  };
                  const vid = String(entry?.id || '').trim();
                  const vTitle = typeof entry?.title === 'string' ? entry.title : String(entry?.title?.toString?.() || '').trim();
                  const vChannel = String(entry?.author?.name || '').trim();
                  const vDur = Math.round(Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0));
                  const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
                  const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
                  addCandidate(vid, vTitle, vChannel, vDur, upgradeYouTubeMusicThumb(bestThumb));
                }
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err || '');
              if (/\b(403|429|consent|bot)\b/i.test(msg)) {
                innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
                break;
              }
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err || '');
          if (/\b(403|429|consent|bot)\b/i.test(msg)) {
            innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
          }
        }
      }

      // Piped fallback when Innertube is in cooldown or returned no video candidates
      if (candidates.length === 0) {
        try {
          const pipedResp = await fetchJsonWithTimeout(
            `https://api.piped.private.coffee/search?q=${encodeURIComponent(q)}&filter=videos`,
            2600
          );
          if (pipedResp.ok) {
            const items = ((pipedResp.data as {
              items?: Array<{
                url?: string;
                title?: string;
                uploaderName?: string;
                duration?: number;
                thumbnail?: string;
              }>;
            })?.items) ?? [];
            for (const it of items.slice(0, 8)) {
              const idMatch = typeof it?.url === 'string' ? it.url.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/) : null;
              const vid = idMatch?.[1] || '';
              if (!vid) continue;
              addCandidate(
                vid,
                String(it.title || '').trim(),
                String(it.uploaderName || '').trim(),
                Math.max(0, Math.round(Number(it.duration || 0))),
                safeHttpsUrl(it.thumbnail)
              );
            }
          }
        } catch {
          // Optional fallback
        }
      }

      if (hintVideoId && !seen.has(hintVideoId)) {
        candidates.push({
          videoId: hintVideoId,
          title: title || 'Track video',
          channel: artist || 'YouTube',
          durationSec,
          thumbnailUrl: `https://i.ytimg.com/vi/${encodeURIComponent(hintVideoId)}/hqdefault.jpg`,
          score: 8,
          kind: 'video',
        });
      }

      candidates.sort((a, b) => b.score - a.score);
      return candidates.slice(0, 6);
    })();

    let ytTimedOut = false;
    let ytTimer: ReturnType<typeof setTimeout> | null = null;
    const ytDone = youtubeWork.finally(() => {
      if (ytTimer) {
        clearTimeout(ytTimer);
        ytTimer = null;
      }
    });

    type ServerCanvasCandidate = {
      videoId: string;
      title: string;
      channel: string;
      durationSec: number;
      thumbnailUrl?: string;
      score: number;
      kind: 'music_video' | 'visualizer' | 'canvas' | 'live' | 'video';
    };

    const ytFallback = (): ServerCanvasCandidate[] =>
      hintVideoId
        ? [
            {
              videoId: hintVideoId,
              title: title || 'Track video',
              channel: artist || 'YouTube',
              durationSec,
              thumbnailUrl: `https://i.ytimg.com/vi/${encodeURIComponent(hintVideoId)}/hqdefault.jpg`,
              score: 8,
              kind: 'video',
            },
          ]
        : [];

    // Wait for direct video providers first; if any hit, give YouTube only a brief 450ms grace
    // window for an optional MV alternative instead of stalling every track for 3.5s.
    const ytHardCap = Promise.race<ServerCanvasCandidate[]>([
      ytDone,
      new Promise<ServerCanvasCandidate[]>((resolve) => {
        ytTimer = setTimeout(() => {
          ytTimedOut = true;
          resolve(ytFallback());
        }, 2500);
      }),
    ]);

    // Track partial resolutions so as soon as a fast studio source hits (Spotify Canvas /
    // Apple Motion / Apple MV), we give slower providers only a brief 650ms grace window
    // instead of stalling cold tracks for 3+ seconds.
    const canvasOutcome: {
      spotifyCanvas: { url: string; uri?: string } | null;
      appleOutcome: {
        result: { url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null;
        failed: boolean;
      };
      appleVideo: { url: string; posterUrl?: string } | null;
      dailymotionHlsUrl: string | null;
    } = {
      spotifyCanvas: null,
      appleOutcome: { result: null, failed: false },
      appleVideo: null,
      dailymotionHlsUrl: null,
    };

    await new Promise<void>((resolve) => {
      let finished = 0;
      let spotifySettled = false;
      let resolved = false;
      let graceTimer: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        if (resolved) return;
        resolved = true;
        if (graceTimer) clearTimeout(graceTimer);
        resolve();
      };
      const maybeScheduleGrace = () => {
        if (graceTimer) return;
        // When live Spotify Canvas auth is active, wait for spotifyCanvasPromise to settle
        // so faster Apple Music responses cannot cut off a genuine Spotify Canvas lookup.
        if (hasSpotifyAuth && !spotifySettled) return;
        if (
          canvasOutcome.spotifyCanvas ||
          canvasOutcome.appleOutcome.result ||
          canvasOutcome.appleVideo
        ) {
          graceTimer = setTimeout(done, 650);
        }
      };
      const onSettled = () => {
        finished += 1;
        if (finished >= 4) done();
        else maybeScheduleGrace();
      };
      spotifyCanvasPromise.then((v) => {
        spotifySettled = true;
        canvasOutcome.spotifyCanvas = v;
        onSettled();
      });
      applePromise.then((v) => {
        canvasOutcome.appleOutcome = v;
        onSettled();
      });
      appleVideoPromise.then((v) => {
        canvasOutcome.appleVideo = v;
        onSettled();
      });
      dailymotionPromise.then((v) => {
        canvasOutcome.dailymotionHlsUrl = v;
        onSettled();
      });
    });

    const { spotifyCanvas, appleOutcome, appleVideo, dailymotionHlsUrl } = canvasOutcome;
    const appleMotion = appleOutcome.result;
    let topCandidates: ServerCanvasCandidate[];
    if (spotifyCanvas || appleMotion || appleVideo || dailymotionHlsUrl) {
      let graceTimer: ReturnType<typeof setTimeout> | null = null;
      topCandidates = await Promise.race<ServerCanvasCandidate[]>([
        ytDone.finally(() => {
          if (graceTimer) {
            clearTimeout(graceTimer);
            graceTimer = null;
          }
        }),
        new Promise<ServerCanvasCandidate[]>((resolve) => {
          graceTimer = setTimeout(() => {
            if (ytTimer) {
              clearTimeout(ytTimer);
              ytTimer = null;
            }
            resolve(ytFallback());
          }, 450);
        }),
      ]);
    } else {
      topCandidates = await ytHardCap;
    }

    const degraded = Boolean(
      !spotifyCanvas && !appleMotion && !appleVideo && !dailymotionHlsUrl && (appleOutcome.failed || ytTimedOut)
    );

    // Stock / ambient VJ MP4 loop backup (runs whenever direct studio clips are missing,
    // ensuring instant smooth <video> fallback even if YouTube iframes are unavailable/blocked)
    let stockMp4Url: string | undefined;
    let stockProvider: 'pexels' | 'pixabay' | 'archive' | undefined;
    let stockAttribution: string | undefined;

    const pexelsKey = getSecret('PEXELS_API_KEY');
    const pixabayKey = getSecret('PIXABAY_API_KEY');

    if (!spotifyCanvas && !appleMotion && !appleVideo && !dailymotionHlsUrl) {
      if (pexelsKey) {
        try {
          const pexelsUrl = `https://api.pexels.com/videos/search?query=${encodeURIComponent(mood)}&orientation=portrait&size=medium&per_page=5`;
          const resp = await fetchJsonWithTimeout(pexelsUrl, 5000, { Authorization: pexelsKey });
          if (resp.ok) {
            const videos = ((resp.data as { videos?: Array<{ video_files?: Array<{ file_type?: string; width?: number; height?: number; link?: string }>; user?: { name?: string } }> })?.videos) ?? [];
            for (const v of videos) {
              const mp4 = (v.video_files ?? [])
                .filter((f) => f.file_type === 'video/mp4' && (f.width || 0) >= 480 && (f.width || 0) <= 1080)
                .sort((a, b) => Math.abs((a.width || 0) - 720) - Math.abs((b.width || 0) - 720))[0];
              const safe = safeHttpsUrl(mp4?.link);
              if (safe) {
                stockMp4Url = safe;
                stockProvider = 'pexels';
                stockAttribution = v.user?.name ? `Pexels · ${v.user.name}` : 'Pexels loop';
                break;
              }
            }
          }
        } catch {
          // Optional fallback
        }
      } else if (pixabayKey) {
        try {
          const pixUrl = `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(mood)}&per_page=5&safesearch=true`;
          const resp = await fetchJsonWithTimeout(pixUrl, 5000);
          if (resp.ok) {
            const hits = ((resp.data as { hits?: Array<{ videos?: { medium?: { url?: string }; small?: { url?: string } }; user?: string }> })?.hits) ?? [];
            for (const h of hits) {
              const safe = safeHttpsUrl(h.videos?.medium?.url || h.videos?.small?.url);
              if (safe) {
                stockMp4Url = safe;
                stockProvider = 'pixabay';
                stockAttribution = h.user ? `Pixabay · ${h.user}` : 'Pixabay loop';
                break;
              }
            }
          }
        } catch {
          // Optional fallback
        }
      }
    }

    if (!stockMp4Url) {
      const picked = pickKeylessMoodLoopClip(cacheKey, mood);
      stockMp4Url = picked.url;
      stockProvider = 'archive';
      stockAttribution = picked.attribution;
      const pickedFile = picked.url.split('/').pop();
      if (pickedFile && ALLOWED_AMBIENT_LOOP_FILES.has(pickedFile)) {
        void fetchAmbientLoopBuffer(pickedFile);
      }
    }

    const payload: Record<string, unknown> = {
      candidates: topCandidates,
      ...(spotifyCanvas
        ? {
            spotifyCanvasUrl: spotifyCanvas.url,
            ...(spotifyCanvas.uri && spotifyCanvas.uri.startsWith('spotify:canvas:')
              ? { spotifyCanvasUri: spotifyCanvas.uri }
              : {}),
          }
        : {}),
      spotifyAuthActive: hasSpotifyAuth,
      ...(appleMotion
        ? {
            appleMotionUrl: appleMotion.url,
            appleMotionAspect: appleMotion.aspect,
            ...(appleMotion.posterUrl ? { appleMotionPosterUrl: appleMotion.posterUrl } : {}),
          }
        : {}),
      ...(appleVideo
        ? {
            appleVideoUrl: appleVideo.url,
            ...(appleVideo.posterUrl ? { appleVideoPosterUrl: appleVideo.posterUrl } : {}),
          }
        : {}),
      ...(dailymotionHlsUrl ? { dailymotionHlsUrl } : {}),
      ...(stockMp4Url ? { stockMp4Url, stockProvider, stockAttribution } : {}),
      ...(degraded ? { degraded: true } : {}),
    };
    if (
      shouldCacheCanvasLookup({
        spotifyCanvasUrl: spotifyCanvas?.url,
        appleMotionUrl: appleMotion?.url,
        appleVideoUrl: appleVideo?.url,
        dailymotionHlsUrl: dailymotionHlsUrl ?? undefined,
        candidates: topCandidates,
        stockMp4Url,
        degraded,
      })
    ) {
      canvasLookupCache.set(cacheKey, payload);
    } else if (!degraded) {
      canvasMissCache.set(cacheKey, payload);
    }
    res.json(payload);
  });

  // 4. Jamendo API v3 Track Search / Popular (server-side secret only)
  app.get('/api/jamendo/tracks', async (req: Request, res: Response) => {
    const clientId = getSecret('JAMENDO_CLIENT_ID');
    if (!clientId) {
      res.json({ tracks: [], configured: false, online: true });
      return;
    }

    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `tracks:${q ? q.toLowerCase() : '__popular__'}:${limit}`;
    const cached = jamendoCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        limit: String(limit),
        include: 'musicinfo',
        audioformat: 'mp32',
      });
      if (q) {
        params.set('namesearch', q);
      } else {
        params.set('order', 'popularity_total');
      }
      const resp = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], configured: true, online: false });
        return;
      }

      const results = (resp.data as { results?: JamendoTrackRaw[] })?.results ?? [];
      const tracks = results.map(mapJamendoTrack).filter(Boolean);
      const payload = { tracks, configured: true, online: true };
      if (tracks.length > 0) jamendoCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false });
    }
  });

  // 5. Jamendo Audio Stream Proxy (used only if an upstream audio URL ever carries client_id)
  app.get('/api/jamendo/stream/:id', async (req: Request, res: Response) => {
    const clientId = getSecret('JAMENDO_CLIENT_ID');
    const id = String(req.params.id ?? '');
    if (!clientId || !/^\d{1,12}$/.test(id)) {
      res.status(400).end();
      return;
    }

    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        id,
        audioformat: 'mp32',
      });
      const meta = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      const first = (meta.data as { results?: JamendoTrackRaw[] })?.results?.[0];
      const audioUrl = safeHttpsUrl(first?.audio);
      if (!audioUrl || !isAllowedJamendoMediaHost(audioUrl)) {
        res.status(404).end();
        return;
      }

      const headers: Record<string, string> = {};
      if (typeof req.headers.range === 'string') {
        headers.Range = req.headers.range;
      }
      const upstream = await fetch(audioUrl, { headers, signal: AbortSignal.timeout(15000) });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).end();
        return;
      }
      res.status(upstream.status);
      const rawContentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentType = sanitizeMimeHeader(rawContentType, 'audio/mpeg');
      res.setHeader('Content-Type', contentType.startsWith('audio/') ? contentType : 'audio/mpeg');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');

      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });

  // 6. Deezer Public API proxies (zero CORS issues, cached 30m)
  app.get('/api/deezer/charts', async (req: Request, res: Response) => {
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `charts:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/chart/0/tracks?limit=${limit}`);
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const data = (resp.data as { data?: DeezerTrackRaw[] })?.data ?? [];
      const tracks = data
        .map(mapDeezerTrack)
        .filter((t): t is NonNullable<ReturnType<typeof mapDeezerTrack>> => Boolean(t))
        .map((t) => ({ ...t, featuredTag: 'Trending' as const }));
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/charts/albums', async (req: Request, res: Response) => {
    const limit = clampLimit(req.query.limit, 12, 25);
    const cacheKey = `charts-albums:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/chart/0/albums?limit=${limit}`);
      if (!resp.ok) {
        res.json({ albums: [], online: false, cached: false });
        return;
      }
      const data = (resp.data as { data?: DeezerAlbumRaw[] })?.data ?? [];
      const albums = data.map((a) => mapDeezerAlbum(a)).filter(Boolean);
      const payload = { albums, online: true };
      if (albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ albums: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/search/tracks', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 25);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }

    const cacheKey = `tracks:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const data = (resp.data as { data?: DeezerTrackRaw[] })?.data ?? [];
      const tracks = data.map(mapDeezerTrack).filter(Boolean);
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/search/albums', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 20);
    if (!q) {
      res.json({ albums: [], online: true });
      return;
    }

    const cacheKey = `albums:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/album?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ albums: [], online: false, cached: false });
        return;
      }
      const data = (resp.data as { data?: DeezerAlbumRaw[] })?.data ?? [];
      const albums = data.map((a) => mapDeezerAlbum(a)).filter(Boolean);
      const payload = { albums, online: true };
      if (albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ albums: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/search/artists', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 3, 10);
    if (!q) {
      res.json({ artists: [], online: true });
      return;
    }

    const cacheKey = `artists:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ artists: [], online: false, cached: false });
        return;
      }
      const data =
        (resp.data as {
          data?: Array<{
            id?: number;
            name?: string;
            picture_xl?: string;
            picture_big?: string;
            picture_medium?: string;
            nb_fan?: number;
          }>;
        })?.data ?? [];
      const artists = data
        .filter((a) => Boolean(a?.name))
        .map((a) => {
          const pic = a.picture_xl || a.picture_big || a.picture_medium || '';
          // Skip Deezer's blank placeholder avatar image (empty md5 hash)
          const validPic =
            pic && /^https:\/\//i.test(pic) && !/\/artist\/\/|\/artist\/d41d8cd98f00b204e9800998ecf8427e/i.test(pic)
              ? pic
              : undefined;
          return {
            id: a.id ? `dzr-artist-${a.id}` : undefined,
            name: String(a.name).trim(),
            pictureUrl: validPic,
            nbFan: typeof a.nb_fan === 'number' ? a.nb_fan : 0,
          };
        });
      const payload = { artists, online: true };
      if (artists.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ artists: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/artist/catalog', async (req: Request, res: Response) => {
    const artist = sanitizeQuery(req.query.artist);
    if (!artist) {
      res.json({ tracks: [], albums: [], online: true });
      return;
    }

    const cacheKey = `artistCatalog:${artist.toLowerCase()}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const searchResp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(artist)}&limit=8`
      );
      if (!searchResp.ok) {
        res.json({ tracks: [], albums: [], online: false, cached: false });
        return;
      }

      const candidates =
        (searchResp.data as {
          data?: Array<{
            id?: number;
            name?: string;
            nb_fan?: number;
          }>;
        })?.data ?? [];
      const exactMatches = candidates
        .filter((c) => c?.id && c?.name && matchesArtistName(c.name, artist))
        .sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0));
      const pickedArtist = exactMatches[0];
      if (!pickedArtist?.id) {
        res.json({ tracks: [], albums: [], online: true });
        return;
      }

      const canonicalName = String(pickedArtist.name || artist).trim();
      const [topResp, albumsResp] = await Promise.all([
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${pickedArtist.id}/top?limit=50`),
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${pickedArtist.id}/albums?limit=100`),
      ]);

      const rawAlbums = albumsResp.ok
        ? ((albumsResp.data as { data?: DeezerAlbumRaw[] })?.data ?? [])
        : [];
      const albums = rawAlbums
        .map((a) => mapDeezerAlbum(a, canonicalName))
        .filter((a): a is NonNullable<ReturnType<typeof mapDeezerAlbum>> => Boolean(a));

      // Build release-date lookup from official artist albums so top tracks get real years & dates
      const albumDateByTitle = new Map<string, { year?: number; releaseDate?: string }>();
      for (const alb of albums) {
        const key = alb.title.toLowerCase().trim();
        if (key && (alb.year || alb.releaseDate) && !albumDateByTitle.has(key)) {
          albumDateByTitle.set(key, { year: alb.year, releaseDate: alb.releaseDate });
        }
      }

      const rawTopTracks = topResp.ok
        ? ((topResp.data as { data?: DeezerTrackRaw[] })?.data ?? [])
        : [];
      const tracks = rawTopTracks
        .map(mapDeezerTrack)
        .filter((t): t is NonNullable<ReturnType<typeof mapDeezerTrack>> => Boolean(t))
        .map((t) => {
          const albMeta =
            albumDateByTitle.get(t.album.toLowerCase().trim()) ||
            albumDateByTitle.get(t.title.toLowerCase().trim());
          if (!albMeta) return t;
          return {
            ...t,
            year: t.year ?? albMeta.year,
            releaseDate: t.releaseDate || albMeta.releaseDate,
          };
        });

      const payload = { tracks, albums, online: true };
      if (tracks.length > 0 || albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], albums: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/related', async (req: Request, res: Response) => {
    const artist = sanitizeQuery(req.query.artist);
    const title = sanitizeQuery(req.query.title);
    const limit = clampLimit(req.query.limit, 5, 10);
    if (!artist) {
      res.json({ relatedArtists: [], tracks: [], online: true });
      return;
    }

    const cacheKey = title
      ? `related:${artist.toLowerCase()}:${title.toLowerCase()}:${limit}`
      : `related:${artist.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const [searchResp, trackSearchResp] = await Promise.all([
        fetchDeezerJson(`${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(artist)}&limit=6`),
        title
          ? fetchDeezerJson(`${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(`${artist} ${title}`)}&limit=6`)
          : Promise.resolve(null),
      ]);
      if (!searchResp.ok) {
        res.json({ relatedArtists: [], tracks: [], online: false, cached: false });
        return;
      }

      const candidates =
        (searchResp.data as {
          data?: Array<{
            id?: number;
            name?: string;
            picture_xl?: string;
            picture_big?: string;
            picture_medium?: string;
            nb_fan?: number;
          }>;
        })?.data ?? [];

      let verifiedArtistId: number | null = null;
      if (title && trackSearchResp?.ok) {
        const titleNorm = title.toLowerCase().replace(/[^a-z0-9\p{L}]+/gu, ' ').trim();
        const trackHits =
          (trackSearchResp.data as {
            data?: Array<{
              title?: string;
              title_short?: string;
              rank?: number;
              artist?: { id?: number; name?: string };
            }>;
          })?.data ?? [];
        const matchedTracks = trackHits
          .filter((t) => {
            if (!t?.artist?.id || !t.artist.name) return false;
            if (!matchesArtistName(t.artist.name, artist)) return false;
            const tn = String(t.title_short || t.title || '').toLowerCase().replace(/[^a-z0-9\p{L}]+/gu, ' ').trim();
            return Boolean(tn && titleNorm && (tn === titleNorm || tn.includes(titleNorm) || titleNorm.includes(tn)));
          })
          .sort((a, b) => (b.rank || 0) - (a.rank || 0));
        if (matchedTracks[0]?.artist?.id) {
          verifiedArtistId = Number(matchedTracks[0].artist.id);
        }
      }

      const exactMatches = candidates.filter((c) => c?.id && c?.name && matchesArtistName(c.name, artist));
      exactMatches.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0));
      const matchedId = verifiedArtistId ?? exactMatches[0]?.id ?? candidates.find((c) => Boolean(c?.id))?.id;
      if (!matchedId) {
        res.json({ relatedArtists: [], tracks: [], online: true });
        return;
      }

      const [relatedResp, radioResp, seedTopResp] = await Promise.all([
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${matchedId}/related?limit=${limit + 3}`),
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${matchedId}/radio?limit=15`),
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${matchedId}/top?limit=5`),
      ]);

      const rawRelated =
        (relatedResp.ok
          ? (relatedResp.data as {
              data?: Array<{
                id?: number;
                name?: string;
                picture_xl?: string;
                picture_big?: string;
                picture_medium?: string;
                nb_fan?: number;
              }>;
            })?.data
          : undefined) ?? [];

      const relatedArtists = rawRelated
        .filter((r) => Boolean(r?.id && r?.name) && !matchesArtistName(String(r.name), artist))
        .slice(0, limit)
        .map((r) => {
          const pic = r.picture_xl || r.picture_big || r.picture_medium || '';
          const validPic =
            pic && /^https:\/\//i.test(pic) && !/\/artist\/\/|\/artist\/d41d8cd98f00b204e9800998ecf8427e/i.test(pic)
              ? pic
              : undefined;
          return {
            id: Number(r.id),
            name: String(r.name).trim(),
            pictureUrl: validPic,
          };
        });

      const relTrackResults = await Promise.all(
        relatedArtists.slice(0, 4).map(async (rel) => {
          try {
            const topResp = await fetchDeezerJson(`${DEEZER_API_BASE}/artist/${rel.id}/top?limit=3`);
            if (!topResp.ok) return [] as Array<Record<string, unknown>>;
            const rawTracks = (topResp.data as { data?: DeezerTrackRaw[] })?.data ?? [];
            return rawTracks.map(mapDeezerTrack).filter(Boolean) as Array<Record<string, unknown>>;
          } catch {
            return [] as Array<Record<string, unknown>>;
          }
        })
      );

      const radioRawTracks = radioResp.ok
        ? ((radioResp.data as { data?: DeezerTrackRaw[] })?.data ?? [])
        : [];
      const radioTracks = radioRawTracks.map(mapDeezerTrack).filter(Boolean) as Array<Record<string, unknown>>;

      const seedRawTracks = seedTopResp.ok
        ? ((seedTopResp.data as { data?: DeezerTrackRaw[] })?.data ?? [])
        : [];
      const seedTracks = seedRawTracks.map(mapDeezerTrack).filter(Boolean) as Array<Record<string, unknown>>;

      // Interleave curated artist radio, related artist tracks, and seed tracks naturally
      const mergedTracks: Array<Record<string, unknown>> = [];
      const seenIds = new Set<string>();
      const pushUnique = (item: Record<string, unknown> | undefined) => {
        if (!item || typeof item.id !== 'string' || seenIds.has(item.id)) return;
        seenIds.add(item.id);
        mergedTracks.push(item);
      };

      const maxRounds = 6;
      for (let round = 0; round < maxRounds; round += 1) {
        pushUnique(radioTracks[round]);
        for (const list of relTrackResults) {
          pushUnique(list[round]);
        }
        if (round < 2) pushUnique(seedTracks[round]);
      }
      for (let i = maxRounds; i < radioTracks.length; i += 1) {
        pushUnique(radioTracks[i]);
      }

      const payload = {
        relatedArtists: relatedArtists.map(({ name, pictureUrl }) => ({ name, pictureUrl })),
        tracks: mergedTracks.slice(0, 16),
        online: true,
      };
      if (payload.relatedArtists.length > 0 || payload.tracks.length > 0) {
        deezerCache.set(cacheKey, payload);
      }
      res.json(payload);
    } catch {
      res.json({ relatedArtists: [], tracks: [], online: false, cached: false });
    }
  });

  app.get('/api/deezer/album/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id ?? '');
    if (!/^\d{1,15}$/.test(id)) {
      res.status(400).json({ tracks: [], online: false });
      return;
    }

    const cacheKey = `album:${id}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/album/${id}`);
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const albumRaw = resp.data as DeezerAlbumRaw & { tracks?: { data?: DeezerTrackRaw[] } };
      const coverUrl =
        safeHttpsUrl(albumRaw.cover_big) ||
        safeHttpsUrl(albumRaw.cover_xl) ||
        safeHttpsUrl(albumRaw.cover_medium);
      const yearMatch = albumRaw.release_date?.match(/\d{4}/);
      const items = (albumRaw.tracks?.data ?? []).map((t, idx) => {
        const mapped = mapDeezerTrack({
          ...t,
          album: {
            id: albumRaw.id,
            title: albumRaw.title,
            cover_big: albumRaw.cover_big,
            cover_medium: albumRaw.cover_medium,
            cover_xl: albumRaw.cover_xl,
          },
          release_date: albumRaw.release_date,
        });
        return {
          position: idx + 1,
          title: t.title || 'Untitled',
          artist: t.artist?.name || albumRaw.artist?.name || 'Unknown Artist',
          durationSec:
            typeof t.duration === 'number' && t.duration > 0
              ? Math.round(t.duration)
              : mapped?.playable
              ? 30
              : 180,
          track: mapped?.playable ? mapped : undefined,
        };
      });

      const payload = {
        tracks: items,
        coverUrl,
        year: yearMatch ? Number(yearMatch[0]) : undefined,
        online: true,
      };
      if (items.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });

  // ── 7. Spotify public metadata-only parser (never streams or returns audio previews) ─
  app.get('/api/spotify/metadata', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const resolvedUrl = await resolveSpotifyShortLinkIfNeeded(rawUrl);
    const parsed = parseSpotifyPublicLink(resolvedUrl);
    if (!parsed) {
      res.status(400).json({
        error: 'Paste a valid public Spotify track, album, or playlist link (open.spotify.com/... or spotify.link/...).',
      });
      return;
    }

    const cacheKey = `${parsed.kind}:${parsed.id}`;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cached = !forceRefresh ? spotifyCache.get(cacheKey) : null;
    if (cached) {
      res.json(cached);
      return;
    }

    const canonicalOembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}`;
    const canonicalEmbedUrl = `https://open.spotify.com/embed/${parsed.kind}/${parsed.id}`;

    try {
      const [oembedResult, embedResult] = await Promise.allSettled([
        fetchJsonWithTimeout(canonicalOembedUrl),
        fetchTextWithTimeout(canonicalEmbedUrl),
      ]);

      const oembedResp = oembedResult.status === 'fulfilled' ? oembedResult.value : null;
      const embedResp = embedResult.status === 'fulfilled' ? embedResult.value : null;

      // Surface rate-limit or private/removed states clearly
      if (oembedResp?.status === 429 || embedResp?.status === 429) {
        res.status(429).json({
          error: 'Spotify rate-limited metadata requests. Please wait a moment or use Exportify CSV import.',
        });
        return;
      }

      const oembedData =
        oembedResp?.ok && oembedResp.data && typeof oembedResp.data === 'object'
          ? (oembedResp.data as { title?: unknown; thumbnail_url?: unknown })
          : null;

      const entity = embedResp?.ok ? extractSpotifyEmbedEntity(embedResp.text) : null;

      if (!oembedData && !entity) {
        const isNotFound = oembedResp?.status === 404 || embedResp?.status === 404;
        if (isNotFound) {
          res.status(404).json({
            error: 'This Spotify link appears to be private, removed, or unavailable.',
          });
          return;
        }
        res.status(502).json({
          error: 'Could not reach Spotify right now. Try again shortly or use Exportify CSV import.',
        });
        return;
      }

      const oembedTitle = cleanSpotifyText(oembedData?.title);
      const oembedThumb = safeHttpsUrl(oembedData?.thumbnail_url);

      // Build strictly metadata-only response (explicitly omit audioPreview / preview_url)
      if (entity) {
        const name = cleanSpotifyText(entity.name) || cleanSpotifyText(entity.title) || oembedTitle || 'Spotify Import';
        const subtitle = cleanSpotifyText(entity.subtitle);
        const releaseDate = extractReleaseDateString(entity.releaseDate);
        const coverUrl = pickSpotifyCoverUrl(entity, oembedThumb);
        const tracks: SpotifyExtractedTrack[] = [];

        if (parsed.kind === 'track') {
          const artistsRaw = Array.isArray(entity.artists) ? entity.artists : [];
          const artistNames = artistsRaw
            .map((a) => cleanSpotifyText((a as { name?: unknown })?.name))
            .filter(Boolean)
            .join(', ');
          const rawDuration = Number(entity.duration);
          const durationMs = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;

          tracks.push({
            spotifyUri: `spotify:track:${parsed.id}`,
            title: name,
            artist: artistNames || subtitle || 'Unknown Artist',
            album: name,
            durationMs,
            coverUrl,
            releaseDate,
          });
        } else {
          const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
          for (const item of rawList) {
            if (!item || typeof item !== 'object') continue;
            const entry = item as Record<string, unknown>;
            const entryType = cleanSpotifyText(entry.entityType).toLowerCase();
            if (entryType && entryType !== 'track') continue;
            const title = cleanSpotifyText(entry.title);
            if (!title) continue;
            const rawUri = cleanSpotifyText(entry.uri);
            const validUri = /^spotify:track:[A-Za-z0-9]{15,30}$/.test(rawUri) ? rawUri : undefined;
            const entryArtists = Array.isArray(entry.artists)
              ? (entry.artists as Array<{ name?: unknown }>)
                  .map((a) => cleanSpotifyText(a?.name))
                  .filter(Boolean)
                  .join(', ')
              : '';
            const rawSubtitleArtist = cleanSpotifyText(entry.subtitle);
            const artist =
              entryArtists ||
              rawSubtitleArtist.replace(/\s*,\s*/g, ', ') ||
              (parsed.kind === 'album' ? subtitle : '') ||
              'Unknown Artist';
            const rawDuration = Number(entry.duration);
            const durationMs = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;

            tracks.push({
              spotifyUri: validUri,
              title,
              artist,
              album: parsed.kind === 'album' ? name : 'Spotify Playlist',
              durationMs,
              coverUrl: parsed.kind === 'album' ? coverUrl : undefined,
              releaseDate: parsed.kind === 'album' ? releaseDate : undefined,
            });
          }
        }

        const truncated = parsed.kind === 'playlist' && tracks.length >= 100;
        const partial = tracks.length === 0 && Boolean(oembedTitle);

        const payload: Record<string, unknown> = {
          kind: parsed.kind,
          spotifyId: parsed.id,
          spotifyUrl: parsed.canonicalUrl,
          name,
          subtitle,
          coverUrl,
          releaseDate,
          partial,
          truncated,
          totalReportedTracks: tracks.length,
          tracks: partial
            ? [
                {
                  spotifyUri: parsed.kind === 'track' ? `spotify:track:${parsed.id}` : undefined,
                  title: oembedTitle,
                  artist: subtitle || 'Unknown Artist',
                  album: oembedTitle,
                  durationMs: 0,
                  coverUrl,
                  releaseDate,
                },
              ]
            : tracks,
          ...(truncated
            ? {
                note: 'Public Spotify embeds include up to 100 tracks without ISRC. Use Exportify CSV for full large playlists.',
              }
            : partial
            ? {
                note: 'Only summary metadata was available from Spotify. Use Exportify CSV to import the full tracklist.',
              }
            : {}),
        };

        spotifyCache.set(cacheKey, payload);
        res.json(payload);
        return;
      }

      // Graceful oEmbed-only fallback when embed page cannot be parsed
      const fallbackPayload: Record<string, unknown> = {
        kind: parsed.kind,
        spotifyId: parsed.id,
        spotifyUrl: parsed.canonicalUrl,
        name: oembedTitle || 'Spotify Import',
        subtitle: '',
        coverUrl: oembedThumb,
        partial: true,
        truncated: false,
        totalReportedTracks: parsed.kind === 'track' ? 1 : 0,
        tracks: oembedTitle
          ? [
              {
                spotifyUri: parsed.kind === 'track' ? `spotify:track:${parsed.id}` : undefined,
                title: oembedTitle,
                artist: 'Spotify Metadata',
                album: oembedTitle,
                durationMs: 0,
                coverUrl: oembedThumb,
              },
            ]
          : [],
        note: 'Spotify only returned basic oEmbed metadata for this link. For full tracklists with ISRC, import an Exportify CSV.',
      };
      spotifyCache.set(cacheKey, fallbackPayload);
      res.json(fallbackPayload);
    } catch {
      res.status(502).json({
        error: 'Could not reach Spotify right now. Try again shortly or use Exportify CSV import.',
      });
    }
  });

  // ── 8. TheAudioDB v1 (artist photos, banners, logos, and bio) ────────────────
  app.get('/api/audiodb/artist', async (req: Request, res: Response) => {
    const name = sanitizeQuery(req.query.name);
    if (!name) {
      res.json({ artist: null, online: true });
      return;
    }
    const cacheKey = `artist:${name.toLowerCase()}`;
    const cached = audioDbCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    const key = getSecret('THEAUDIODB_KEY') || '123';
    try {
      const url = `${AUDIODB_API_BASE}/${encodeURIComponent(key)}/search.php?s=${encodeURIComponent(name)}`;
      const resp = await fetchJsonWithTimeout(url);
      if (!resp.ok) {
        res.status(502).json({ artist: null, online: false });
        return;
      }
      const candidates = (resp.data as { artists?: Array<Record<string, unknown>> | null })?.artists;
      const raw = pickMatchingAudioDbArtist(candidates, name);
      if (!raw || typeof raw !== 'object') {
        const empty = { artist: null, online: true };
        audioDbCache.set(cacheKey, empty);
        res.json(empty);
        return;
      }
      const cleanStr = (val: unknown): string | undefined =>
        typeof val === 'string' && val.trim() ? val.trim() : undefined;
      const yearNum = Number(raw.intFormedYear);
      const profile = {
        id: cleanStr(raw.idArtist),
        name: cleanStr(raw.strArtist) || name,
        thumbUrl: safeHttpsUrl(raw.strArtistThumb),
        bannerUrl: safeHttpsUrl(raw.strArtistBanner),
        fanartUrl: safeHttpsUrl(raw.strArtistFanart),
        logoUrl: safeHttpsUrl(raw.strArtistLogo),
        bio: cleanStr(raw.strBiographyEN),
        genre: cleanStr(raw.strGenre),
        style: cleanStr(raw.strStyle),
        mood: cleanStr(raw.strMood),
        country: cleanStr(raw.strCountry),
        formedYear: Number.isFinite(yearNum) && yearNum > 1800 ? yearNum : undefined,
        website: safeHttpsUrl(raw.strWebsite ? (String(raw.strWebsite).startsWith('http') ? raw.strWebsite : `https://${raw.strWebsite}`) : undefined),
      };
      const payload = { artist: profile, online: true };
      audioDbCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ artist: null, online: false });
    }
  });

  // ── 9. Radio Browser with dynamic _api._tcp SRV mirror discovery ─────────────
  app.get('/api/radio/stations', async (req: Request, res: Response) => {
    const name = sanitizeQuery(req.query.q);
    const tag = sanitizeQuery(req.query.tag);
    const country = sanitizeQuery(req.query.country);
    const limit = clampLimit(req.query.limit, 18, 40);

    const cacheKey = `radio:${name.toLowerCase()}:${tag.toLowerCase()}:${country.toLowerCase()}:${limit}`;
    const cached = radioCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    const params = new URLSearchParams({
      limit: String(limit),
      hidebroken: 'true',
      lastcheckok: '1',
      order: 'clickcount',
      reverse: 'true',
    });
    if (name) params.set('name', name);
    if (tag) params.set('tag', tag);
    if (country) params.set('country', country);

    const hosts = await getRadioBrowserHosts();
    for (const host of hosts.slice(0, 3)) {
      try {
        const resp = await fetchJsonWithTimeout(`https://${host}/json/stations/search?${params.toString()}`);
        if (!resp.ok || !Array.isArray(resp.data)) continue;
        const stations = resp.data
          .filter((s: Record<string, unknown>) => s && s.stationuuid && (s.url_resolved || s.url))
          .map((s: Record<string, unknown>) => {
            const rawUrl = String(s.url_resolved || s.url || '');
            const streamUrl = safeHttpsUrl(rawUrl) || (rawUrl.startsWith('http://') ? rawUrl : undefined);
            if (!streamUrl) return null;
            const tags = String(s.tags || '')
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
              .slice(0, 4);
            const primaryGenre = tags[0] ? tags[0].charAt(0).toUpperCase() + tags[0].slice(1) : 'Radio';
            const codec = String(s.codec || 'MP3').toUpperCase();
            const bitrate = Number(s.bitrate || 0);
            const countryLabel = String(s.country || s.countrycode || 'Global');
            const stationId = String(s.stationuuid);
            const title = String(s.name || 'Live Radio Station').trim();
            return {
              id: `rad-live-${stationId}`,
              title,
              artist: `${countryLabel} · ${primaryGenre}`,
              album: 'Radio Browser Live',
              durationSec: 0,
              source: 'radio',
              playable: true,
              isLive: true,
              streamUrl,
              listeners: Number(s.clickcount ?? s.votes ?? 0),
              streamFrequency: String(s.countrycode || 'WEB'),
              formatLabel: `Live · ${codec} ${bitrate > 0 ? `${bitrate} kbps` : 'Live'}`,
              genre: primaryGenre,
              country: countryLabel,
              tags,
              energy: 0.55,
              plays: Number(s.clickcount ?? 0),
              addedAt: new Date().toISOString().slice(0, 10),
              synthRootHz: 123.47,
              subtitle: tags.length > 0 ? `Tags: ${tags.join(', ')}` : `Live internet radio from ${countryLabel}.`,
              artwork: {
                imageUrl: safeHttpsUrl(s.favicon),
                palette: ['#1b060b', '#4d0f1d', '#f85038'],
                motif: deterministicMotif(stationId),
                monogram: title.slice(0, 2).toUpperCase(),
              },
            };
          })
          .filter(Boolean)
          .sort((a, b) => {
            const aHttps = (a?.streamUrl ?? '').startsWith('https://') ? 1 : 0;
            const bHttps = (b?.streamUrl ?? '').startsWith('https://') ? 1 : 0;
            if (aHttps !== bHttps) return bHttps - aHttps;
            return (b?.plays ?? 0) - (a?.plays ?? 0);
          });

        const payload = { stations, mirror: host, online: true };
        if (stations.length > 0) radioCache.set(cacheKey, payload);
        res.json(payload);
        return;
      } catch {
        // Try next discovered mirror
      }
    }

    res.status(502).json({ stations: [], online: false });
  });

  // ── 10. Internet Archive free audio & live concerts (MP3/M4A/OGG/OPUS/FLAC/WAV) ──
  const ARCHIVE_AUDIO_EXT_REGEX = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;
  const encodeArchivePath = (identifier: string, fileName: string): string =>
    `${ARCHIVE_API_BASE}/download/${encodeURIComponent(identifier)}/${fileName
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/')}`;

  const pickBestArchiveAudioFile = (
    files: Array<{ name?: string; title?: string; length?: string | number; size?: string | number }>,
    query: string
  ) => {
    const qWords = query
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    const extScore = (name: string): number => {
      const low = name.toLowerCase();
      if (low.endsWith('.mp3')) return 30;
      if (low.endsWith('.m4a') || low.endsWith('.aac')) return 26;
      if (low.endsWith('.ogg') || low.endsWith('.oga') || low.endsWith('.opus')) return 22;
      if (low.endsWith('.flac')) return 18;
      if (low.endsWith('.wav')) return 14;
      return 0;
    };

    const candidates = files.filter((f) => {
      if (typeof f.name !== 'string') return false;
      const low = f.name.toLowerCase();
      if (!ARCHIVE_AUDIO_EXT_REGEX.test(low)) return false;
      if (low.includes('_vbr.mp3') && files.some((o) => typeof o.name === 'string' && o.name.toLowerCase().endsWith('.mp3') && !o.name.toLowerCase().includes('_vbr.mp3'))) {
        // _vbr.mp3 is fine too if no clean mp3 exists; still allow with lower score
      }
      const sizeBytes = Number(f.size || 0);
      if (sizeBytes > 0 && (sizeBytes < 50_000 || sizeBytes > 64 * 1024 * 1024)) return false;
      return true;
    });

    if (candidates.length === 0) return null;

    return [...candidates].sort((a, b) => {
      const hayA = `${a.title || ''} ${a.name || ''}`.toLowerCase();
      const hayB = `${b.title || ''} ${b.name || ''}`.toLowerCase();
      const hitsA = qWords.filter((w) => hayA.includes(w)).length * 25;
      const hitsB = qWords.filter((w) => hayB.includes(w)).length * 25;
      const scoreA = hitsA + extScore(a.name || '') - (String(a.name || '').includes('_64kb') ? 10 : 0);
      const scoreB = hitsB + extScore(b.name || '') - (String(b.name || '').includes('_64kb') ? 10 : 0);
      return scoreB - scoreA;
    })[0];
  };

  app.get('/api/archive/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 6, 12);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }

    const cacheKey = `search:${q.toLowerCase()}:${limit}`;
    const cached = archiveCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    const safeToken = q.replace(/["\\():\[\]{}^~*?!&|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!safeToken) {
      res.json({ tracks: [], online: true });
      return;
    }

    try {
      const lucene = `(mediatype:audio OR mediatype:etree) AND (title:(${safeToken}) OR creator:(${safeToken}) OR (${safeToken}))`;
      const searchUrl =
        `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(lucene)}` +
        `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=${Math.min(limit * 2, 16)}&output=json`;
      const resp = await fetchJsonWithTimeout(searchUrl);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], online: false });
        return;
      }
      const docs = ((resp.data as { response?: { docs?: Array<Record<string, unknown>> } })?.response?.docs ?? []).slice(0, limit);
      const tracks: Record<string, unknown>[] = [];

      const resolved = await Promise.allSettled(
        docs.map(async (doc) => {
          const id = typeof doc.identifier === 'string' ? doc.identifier.trim() : '';
          if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) return null;
          const metaResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(id)}`);
          if (!metaResp.ok) return null;
          const meta = metaResp.data as {
            files?: Array<{ name?: string; title?: string; length?: string | number; size?: string | number }>;
            metadata?: { title?: string; creator?: string | string[] };
          };
          const files = Array.isArray(meta?.files) ? meta.files : [];
          const pick = pickBestArchiveAudioFile(files, safeToken);
          if (!pick?.name) return null;
          const streamUrl = safeHttpsUrl(encodeArchivePath(id, pick.name));
          if (!streamUrl) return null;

          const rawTitle = typeof doc.title === 'string' ? doc.title.trim() : String(meta?.metadata?.title || pick.title || id);
          const creatorRaw = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator;
          const artist = typeof creatorRaw === 'string' && creatorRaw.trim() ? creatorRaw.trim() : 'Internet Archive';
          const rawLen = Number(pick.length);
          const lenNum = Number.isFinite(rawLen) && rawLen > 0 ? Math.round(rawLen) : parseMmSsDuration(String(pick.length || ''));
          const yearNum = Number(doc.year);
          const ext = (pick.name.split('.').pop()?.toUpperCase() || 'MP3').replace('OGA', 'OGG');

          return {
            id: `arc-${id}`,
            title: rawTitle.slice(0, 120),
            artist: artist.slice(0, 100),
            album: 'Internet Archive',
            durationSec: lenNum > 0 ? lenNum : 0,
            source: 'archive',
            playable: true,
            streamUrl,
            formatLabel: `Archive · ${ext}`,
            genre: 'Archive',
            year: Number.isFinite(yearNum) && yearNum > 1880 ? yearNum : undefined,
            plays: Number(doc.downloads || 0),
            addedAt: new Date().toISOString().slice(0, 10),
            artwork: {
              imageUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
              palette: ['#121016', '#2a2232', '#F06078'],
              motif: deterministicMotif(id),
              monogram: rawTitle.slice(0, 2).toUpperCase(),
            },
          };
        })
      );

      for (const r of resolved) {
        if (r.status === 'fulfilled' && r.value) tracks.push(r.value);
      }

      const payload = { tracks, online: true };
      if (tracks.length > 0) archiveCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });

  app.get('/api/archive/metadata/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) {
      res.status(400).json({ error: 'Invalid Internet Archive identifier.' });
      return;
    }
    const cacheKey = `meta:${id}`;
    const cached = archiveCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(id)}`);
      if (!resp.ok) {
        res.status(resp.status === 404 ? 404 : 502).json({ error: 'Archive metadata unavailable.' });
        return;
      }
      const raw = resp.data as {
        metadata?: { title?: string; creator?: string | string[]; date?: string };
        files?: Array<{ name?: string; length?: string | number; format?: string }>;
      };
      const files = (Array.isArray(raw.files) ? raw.files : [])
        .filter((f) => typeof f.name === 'string' && ARCHIVE_AUDIO_EXT_REGEX.test(f.name))
        .slice(0, 50)
        .map((f) => ({
          name: f.name,
          format: f.format,
          length: f.length,
          url: safeHttpsUrl(encodeArchivePath(id, String(f.name))),
        }));
      const payload = {
        identifier: id,
        metadata: {
          title: raw.metadata?.title,
          creator: raw.metadata?.creator,
          date: raw.metadata?.date,
        },
        files,
      };
      archiveCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Could not reach Internet Archive.' });
    }
  });

  // ── 11. MusicBrainz rate-limited proxy (<=1 req/s + proper User-Agent) ───────
  app.get('/api/musicbrainz/release-groups', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ 'release-groups': [] });
      return;
    }
    const cacheKey = `rg-search:${q.toLowerCase()}:${limit}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const url = `${MUSICBRAINZ_API_BASE}/release-group/?query=${encodeURIComponent(q)}&limit=${limit}&fmt=json`;
      const resp = await fetchMusicBrainzJson(url);
      if (!resp.ok || !resp.data || typeof resp.data !== 'object') {
        res.json({ 'release-groups': [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data as Record<string, unknown>);
      res.json(resp.data);
    } catch {
      res.json({ 'release-groups': [], online: false });
    }
  });

  app.get('/api/musicbrainz/release-group/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!/^[0-9a-f-]{32,40}$/i.test(id)) {
      res.status(400).json({ error: 'Invalid MusicBrainz release-group ID.' });
      return;
    }
    const cacheKey = `rg:${id}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchMusicBrainzJson(
        `${MUSICBRAINZ_API_BASE}/release-group/${encodeURIComponent(id)}?inc=releases&fmt=json`
      );
      if (!resp.ok || !resp.data || typeof resp.data !== 'object') {
        res.json({ releases: [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data as Record<string, unknown>);
      res.json(resp.data);
    } catch {
      res.json({ releases: [], online: false });
    }
  });

  app.get('/api/musicbrainz/release/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!/^[0-9a-f-]{32,40}$/i.test(id)) {
      res.status(400).json({ error: 'Invalid MusicBrainz release ID.' });
      return;
    }
    const cacheKey = `rel:${id}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchMusicBrainzJson(
        `${MUSICBRAINZ_API_BASE}/release/${encodeURIComponent(id)}?inc=recordings+artist-credits&fmt=json`
      );
      if (!resp.ok || !resp.data || typeof resp.data !== 'object') {
        res.json({ media: [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data as Record<string, unknown>);
      res.json(resp.data);
    } catch {
      res.json({ media: [], online: false });
    }
  });

  // ── 12. Openverse CC / public-domain audio proxy (keyless, allowlisted) ─────
  app.get('/api/openverse/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ results: [], online: true });
      return;
    }

    const cacheKey = `ov:${q.toLowerCase()}:${limit}`;
    const cached = openverseCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    if (Date.now() < openverseCooldownUntil) {
      res.json({ results: [], online: true });
      return;
    }

    try {
      const params = new URLSearchParams({
        q,
        category: 'music',
        page_size: String(limit),
      });
      const resp = await fetch(`${OPENVERSE_API_BASE}/audio/?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': VESPER_USER_AGENT,
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (resp.status === 429) {
        openverseCooldownUntil = Date.now() + OPENVERSE_COOLDOWN_MS;
        res.json({ results: [], online: true });
        return;
      }
      if (!resp.ok) {
        res.json({ results: [], online: false });
        return;
      }
      const raw = (await resp.json()) as { results?: Array<Record<string, unknown>> };
      const items = Array.isArray(raw.results) ? raw.results : [];
      const sanitizedResults = items
        .map((item) => {
          const id = String(item.id || '').trim();
          const url = String(item.url || '').trim();
          if (!id || !url.startsWith('https://')) return null;
          let parsedHost = '';
          try {
            const u = new URL(url);
            parsedHost = u.hostname.toLowerCase();
            if (u.protocol !== 'https:') return null;
            if (
              parsedHost === 'localhost' ||
              parsedHost.startsWith('127.') ||
              parsedHost.startsWith('10.') ||
              parsedHost.startsWith('192.168.') ||
              parsedHost === '169.254.169.254'
            ) {
              return null;
            }
          } catch {
            return null;
          }
          const thumbRaw = typeof item.thumbnail === 'string' && item.thumbnail.startsWith('https://')
            ? item.thumbnail
            : undefined;
          const audioSet = item.audio_set && typeof item.audio_set === 'object'
            ? (item.audio_set as Record<string, unknown>)
            : null;
          const album = audioSet && typeof audioSet.title === 'string' ? audioSet.title.trim() : '';
          const tags = Array.isArray(item.tags)
            ? item.tags
                .map((t) => (t && typeof t === 'object' ? String((t as Record<string, unknown>).name || '').trim() : ''))
                .filter(Boolean)
                .slice(0, 4)
            : [];
          return {
            id,
            title: String(item.title || '').trim(),
            creator: String(item.creator || '').trim(),
            album,
            url,
            thumbnail: thumbRaw,
            durationMs: Number(item.duration || 0),
            filetype: String(item.filetype || 'mp3').trim().toUpperCase().slice(0, 6),
            license: String(item.license || 'cc').trim().toUpperCase().slice(0, 12),
            provider: String(item.source || item.provider || 'openverse').trim().slice(0, 24),
            tags,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x && x.title));

      const payload = { results: sanitizedResults, online: true };
      openverseCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ results: [], online: false });
    }
  });

  // ── 13. ListenBrainz Fresh Releases proxy (keyless discovery metadata) ──────
  app.get('/api/listenbrainz/fresh-releases', async (req: Request, res: Response) => {
    const days = Math.min(30, Math.max(1, Number(req.query.days) || 14));
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `lb:fresh:${days}:${limit}`;
    const cached = listenBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetch(
        `${LISTENBRAINZ_API_BASE}/explore/fresh-releases/?days=${days}&sort=release_date`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': VESPER_USER_AGENT,
          },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }
      );
      if (!resp.ok) {
        res.json({ releases: [], online: false });
        return;
      }
      const raw = (await resp.json()) as { payload?: { releases?: Array<Record<string, unknown>> } };
      const allReleases = Array.isArray(raw.payload?.releases) ? raw.payload.releases : [];
      // Prioritize releases that have Cover Art Archive artwork so shelves look sharp
      const withArt = allReleases.filter((r) => typeof r.caa_release_mbid === 'string' && r.caa_release_mbid.length >= 32);
      const picked = (withArt.length >= limit ? withArt : [...withArt, ...allReleases.filter((r) => !r.caa_release_mbid)])
        .slice(0, limit)
        .map((r) => {
          const releaseMbid = String(r.release_mbid || '').trim();
          const releaseGroupMbid = String(r.release_group_mbid || '').trim();
          const caaMbid = String(r.caa_release_mbid || '').trim();
          const validCaa = /^[0-9a-f-]{32,40}$/i.test(caaMbid) ? caaMbid : '';
          const releaseDate = String(r.release_date || '').trim();
          const year = Number(releaseDate.slice(0, 4)) || undefined;
          const tags = Array.isArray(r.release_tags)
            ? r.release_tags.map((t) => String(t)).filter(Boolean).slice(0, 3)
            : [];
          return {
            releaseMbid,
            releaseGroupMbid,
            title: String(r.release_name || '').trim(),
            artist: String(r.artist_credit_name || '').trim(),
            releaseType: String(r.release_group_primary_type || 'Album').trim(),
            year,
            coverUrl: validCaa ? `https://coverartarchive.org/release/${encodeURIComponent(validCaa)}/front-500` : undefined,
            genre: tags[0],
          };
        })
        .filter((r) => Boolean(r.title && r.artist));

      const payload = { releases: picked, online: true };
      listenBrainzCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ releases: [], online: false });
    }
  });

  // ── 14. ccMixter Creative Commons full-length MP3 search & Range stream proxy ──
  app.get('/api/ccmixter/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 16);
    if (!q) {
      res.json({ results: [], online: true });
      return;
    }

    const cacheKey = `ccm:${q.toLowerCase()}:${limit}`;
    const cached = ccmixterCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const cleanTag = q.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const upstreamUrl =
      cleanTag && !q.includes(' ')
        ? `${CCMIXTER_API_BASE}?tags=${encodeURIComponent(cleanTag)}&f=json&limit=${limit}`
        : `${CCMIXTER_API_BASE}?search=${encodeURIComponent(q)}&search_type=any&f=json&limit=${limit}`;

    try {
      const resp = await fetch(upstreamUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': VESPER_USER_AGENT,
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!resp.ok) {
        res.json({ results: [], online: false });
        return;
      }
      const raw = (await resp.json()) as Array<{
        upload_id?: number | string;
        upload_name?: string;
        user_real_name?: string;
        user_name?: string;
        upload_date_format?: string;
        license_name?: string;
        upload_extra?: { usertags?: string; bpm?: number | string };
        files?: Array<{
          download_url?: string;
          file_num_download?: number;
          file_format_info?: { default_ext?: string; ps?: string };
        }>;
      }>;
      const items = Array.isArray(raw) ? raw : [];
      const results = items
        .map((item) => {
          const id = String(item.upload_id || '').trim();
          const title = String(item.upload_name || '').trim();
          if (!id || !title) return null;

          const mp3File = (item.files ?? []).find((f) => {
            const url = typeof f.download_url === 'string' ? f.download_url.trim() : '';
            const lowerUrl = url.toLowerCase();
            const ext = String(f.file_format_info?.default_ext || '').toLowerCase();
            return (
              url.startsWith('https://ccmixter.org/content/') &&
              (ext === 'mp3' || lowerUrl.endsWith('.mp3'))
            );
          });
          if (!mp3File?.download_url) return null;

          // Validate strict host/path allowlist before generating proxy URL
          let parsedUrl: URL;
          try {
            parsedUrl = new URL(mp3File.download_url);
          } catch {
            return null;
          }
          if (
            parsedUrl.protocol !== 'https:' ||
            parsedUrl.hostname.toLowerCase() !== 'ccmixter.org' ||
            !parsedUrl.pathname.startsWith('/content/') ||
            !parsedUrl.pathname.toLowerCase().endsWith('.mp3')
          ) {
            return null;
          }

          const psParts = String(mp3File.file_format_info?.ps || '')
            .split(':')
            .map((p) => Number(p));
          const durationSec =
            psParts.length === 2 && psParts.every((n) => Number.isFinite(n) && n >= 0)
              ? psParts[0] * 60 + psParts[1]
              : psParts.length === 3 && psParts.every((n) => Number.isFinite(n) && n >= 0)
              ? psParts[0] * 3600 + psParts[1] * 60 + psParts[2]
              : 0;
          if (durationSec > 0 && durationSec < 25) return null;

          const artist = String(item.user_real_name || item.user_name || 'ccMixter Artist').trim();
          const tags = String(item.upload_extra?.usertags || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 4);
          const bpmNum = Number(item.upload_extra?.bpm);
          const yearMatch = String(item.upload_date_format || '').match(/\b(19|20)\d{2}\b/);

          return {
            id,
            title,
            artist,
            streamUrl: `/api/ccmixter/stream?url=${encodeURIComponent(parsedUrl.toString())}`,
            durationSec,
            bpm: Number.isFinite(bpmNum) && bpmNum > 0 ? Math.round(bpmNum) : undefined,
            license: String(item.license_name || 'CC').trim().slice(0, 18),
            tags,
            plays: Number(mp3File.file_num_download || 0),
            year: yearMatch ? Number(yearMatch[0]) : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const payload = { results, online: true };
      if (results.length > 0) ccmixterCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ results: [], online: false });
    }
  });

  app.get('/api/ccmixter/stream', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    let target: URL;
    try {
      target = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }

    // Strict SSRF allowlist: only HTTPS MP3 assets under ccmixter.org/content/
    if (
      target.protocol !== 'https:' ||
      target.hostname.toLowerCase() !== 'ccmixter.org' ||
      !target.pathname.startsWith('/content/') ||
      !target.pathname.toLowerCase().endsWith('.mp3')
    ) {
      res.status(403).end();
      return;
    }

    const headers: Record<string, string> = {
      Referer: 'https://ccmixter.org/',
      'User-Agent': VESPER_USER_AGENT,
    };
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      headers.Range = rangeHeader;
    }

    try {
      let currentTarget = await assertSafePublicHttpsUrl(target.toString());
      let upstream: globalThis.Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const resp = await fetch(currentTarget.toString(), {
          redirect: 'manual',
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) break;
          const next = new URL(loc, currentTarget);
          currentTarget = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        upstream = resp;
        break;
      }
      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        res.status(upstream?.status === 404 ? 404 : 502).end();
        return;
      }

      res.status(upstream.status);
      const ct = sanitizeMimeHeader(upstream.headers.get('content-type'), 'audio/mpeg');
      const safeCt = ct.startsWith('audio/') ? ct : 'audio/mpeg';
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      res.setHeader('Content-Type', safeCt);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);

      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });

  // ── 15. Phish.in v2 live concert MP3 proxy (keyless, full live recordings) ──
  app.get('/api/phishin/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 6, 12);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }

    const cacheKey = `phish:${q.toLowerCase()}:${limit}`;
    const cached = phishinCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const songSlug = q
        .toLowerCase()
        .replace(/\bphish\b/g, '')
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

      let rawTracks: Array<{
        id?: number;
        title?: string;
        duration?: number;
        mp3_url?: string;
        likes_count?: number;
        show_date?: string;
      }> = [];
      let coverUrl: string | undefined;

      if (songSlug) {
        const trResp = await fetchJsonWithTimeout(
          `${PHISHIN_API_BASE}/tracks?song_slug=${encodeURIComponent(songSlug)}&per_page=${limit}&sort=likes_count:desc`
        );
        if (trResp.ok) {
          rawTracks = ((trResp.data as { tracks?: typeof rawTracks })?.tracks ?? []).slice(0, limit);
        }
      }

      if (rawTracks.length === 0) {
        const showsResp = await fetchJsonWithTimeout(
          `${PHISHIN_API_BASE}/shows?per_page=1&sort=likes_count:desc`
        );
        if (showsResp.ok) {
          const topShow = (showsResp.data as {
            shows?: Array<{ date?: string; cover_art_urls?: { medium?: string } }>;
          })?.shows?.[0];
          coverUrl = safeHttpsUrl(topShow?.cover_art_urls?.medium);
          if (topShow?.date) {
            const detail = await fetchJsonWithTimeout(`${PHISHIN_API_BASE}/shows/${encodeURIComponent(topShow.date)}`);
            if (detail.ok) {
              rawTracks = ((detail.data as { tracks?: typeof rawTracks })?.tracks ?? []).slice(0, limit);
            }
          }
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      const tracks = rawTracks
        .map((t) => {
          const mp3 = safeHttpsUrl(t.mp3_url);
          if (!mp3 || !t.id || !t.title) return null;
          return {
            id: `arc-phish-${t.id}`,
            title: t.title.trim(),
            artist: 'Phish',
            album: t.show_date ? `Live · ${t.show_date}` : 'Phish Live Archive',
            durationSec: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration / 1000) : 360,
            source: 'archive',
            playable: true,
            streamUrl: mp3,
            formatLabel: 'Archive · Live MP3',
            genre: 'Jam Band',
            energy: 0.72,
            plays: Number(t.likes_count || 0),
            addedAt: today,
            artwork: {
              imageUrl: coverUrl,
              palette: ['#101820', '#243c52', '#F06078'],
              motif: deterministicMotif(String(t.id)),
              monogram: 'PH',
            },
          };
        })
        .filter(Boolean);

      const payload = { tracks, online: true };
      if (tracks.length > 0) phishinCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });

  // ── 15b. Server-side Audius search proxy (avoids browser CORS/adblock drops) ──
  const mapServerAudiusTrack = (raw: {
    id?: string;
    title?: string;
    duration?: number;
    genre?: string;
    mood?: string | null;
    play_count?: number;
    release_date?: string | null;
    artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string } | null;
    user?: { name?: string; handle?: string };
    description?: string | null;
    bpm?: number | null;
  }) => {
    const id = String(raw?.id || '').trim();
    const title = String(raw?.title || '').trim();
    if (!id || !title) return null;
    const artworkUrl =
      safeHttpsUrl(raw.artwork?.['480x480']) ||
      safeHttpsUrl(raw.artwork?.['1000x1000']) ||
      safeHttpsUrl(raw.artwork?.['150x150']);
    const yearMatch = String(raw.release_date || '').match(/\d{4}/);
    const today = new Date().toISOString().slice(0, 10);
    return {
      id: `aud-live-${id}`,
      title,
      artist: String(raw.user?.name || raw.user?.handle || 'Audius Artist').trim(),
      album: raw.mood ? `${raw.mood} Sessions` : 'Audius Stream',
      durationSec: typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 210,
      source: 'audius',
      playable: true,
      streamUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(id)}/stream?app_name=vesper`,
      formatLabel: 'Audius · 320 kbps',
      genre: raw.genre || 'Electronic',
      year: yearMatch ? Number(yearMatch[0]) : undefined,
      bpm: typeof raw.bpm === 'number' ? raw.bpm : undefined,
      energy: 0.68,
      plays: typeof raw.play_count === 'number' ? raw.play_count : 0,
      addedAt: today,
      subtitle: raw.description || undefined,
      artwork: {
        imageUrl: artworkUrl,
        palette: ['#14080d', '#3e1222', '#f06078'] as [string, string, string],
        motif: deterministicMotif(id || title),
        monogram: title.slice(0, 2).toUpperCase(),
      },
    };
  };

  const fetchAudiusTracksServer = async (q: string, limit: number) => {
    const cacheKey = `aud:${q.toLowerCase()}:${limit}`;
    const cached = audiusCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks as Array<Record<string, unknown>>;
    const resp = await fetchJsonWithTimeout(
      `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(q)}&app_name=vesper&limit=${limit}`,
      6000
    );
    if (!resp.ok) return [] as Array<Record<string, unknown>>;
    const raw = ((resp.data as { data?: Array<Parameters<typeof mapServerAudiusTrack>[0]> })?.data ?? []);
    const tracks = raw.map(mapServerAudiusTrack).filter(Boolean) as Array<Record<string, unknown>>;
    if (tracks.length > 0) audiusCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };

  app.get('/api/audius/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 10, 25);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchAudiusTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });

  // ── 15c. Wikimedia Commons public-domain & CC audio search proxy (keyless) ──
  const cleanWikiAudioTitle = (rawTitle: string): string =>
    rawTitle
      .replace(/^File:/i, '')
      .replace(/\.(ogg|oga|opus|mp3|flac|wav|m4a)$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const fetchWikimediaTracksServer = async (q: string, limit: number) => {
    const cacheKey = `wiki:${q.toLowerCase()}:${limit}`;
    const cached = wikimediaCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks as Array<Record<string, unknown>>;

    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: String(Math.min(Math.max(limit * 2, 8), 20)),
      gsrsearch: `filetype:audio ${q}`,
      prop: 'imageinfo',
      iiprop: 'url|mime|size',
      format: 'json',
    });
    const resp = await fetchJsonWithTimeout(`${WIKIMEDIA_API_BASE}?${params.toString()}`, 6000);
    if (!resp.ok) return [] as Array<Record<string, unknown>>;

    const pagesObj = (resp.data as {
      query?: {
        pages?: Record<
          string,
          {
            pageid?: number;
            title?: string;
            imageinfo?: Array<{ url?: string; mime?: string; size?: number }>;
          }
        >;
      };
    })?.query?.pages;
    if (!pagesObj) return [] as Array<Record<string, unknown>>;

    const today = new Date().toISOString().slice(0, 10);
    const tracks: Array<Record<string, unknown>> = [];
    for (const page of Object.values(pagesObj)) {
      const info = page.imageinfo?.[0];
      const audioUrl = safeHttpsUrl(info?.url);
      if (!audioUrl || !page.pageid || !page.title) continue;
      const mime = String(info?.mime || '').toLowerCase();
      const sizeBytes = Number(info?.size || 0);
      if (sizeBytes > 0 && sizeBytes < 60_000) continue; // Skip tiny sound effects / spoken clips
      if (sizeBytes > 60 * 1024 * 1024) continue;
      if (!/\.(ogg|oga|opus|mp3|flac|wav|m4a)(\?|$)/i.test(audioUrl) && !mime.includes('audio') && !mime.includes('ogg')) {
        continue;
      }
      const extMatch = audioUrl.match(/\.(ogg|oga|opus|mp3|flac|wav|m4a)(\?|$)/i);
      const extLabel = (extMatch?.[1] || 'OGG').toUpperCase().replace('OGA', 'OGG');
      const cleaned = cleanWikiAudioTitle(page.title);
      if (!cleaned) continue;

      const split = cleaned.split(/\s+[-–—]\s+/);
      const artist = split.length >= 2 && split[0].length <= 48 ? split[0].trim() : 'Wikimedia Commons';
      const title = split.length >= 2 && split[0].length <= 48 ? split.slice(1).join(' - ').trim() : cleaned;
      const approxDuration = sizeBytes > 0 ? Math.min(900, Math.max(45, Math.round(sizeBytes / 16000))) : 180;

      tracks.push({
        id: `wiki-${page.pageid}`,
        title: title || cleaned,
        artist,
        album: 'Wikimedia Commons Audio',
        durationSec: approxDuration,
        source: 'archive',
        playable: true,
        streamUrl: audioUrl,
        formatLabel: `Wikimedia · ${extLabel}`,
        genre: 'Public Domain',
        energy: 0.5,
        plays: 0,
        addedAt: today,
        artwork: {
          palette: ['#10181f', '#244052', '#70d69c'] as [string, string, string],
          motif: deterministicMotif(String(page.pageid)),
          monogram: (artist[0] || title[0] || 'W').toUpperCase(),
        },
      });
      if (tracks.length >= limit) break;
    }

    if (tracks.length > 0) wikimediaCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };

  app.get('/api/wikimedia/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 20);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchWikimediaTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });

  // ── 15d. HearThis.at keyless full-length music & remix provider ──
  const fetchHearThisTracksServer = async (q: string, limit: number) => {
    const cacheKey = `ht:${q.toLowerCase()}:${limit}`;
    const cached = hearthisCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks as Array<Record<string, unknown>>;
    if (Date.now() < hearthisCooldownUntil) return [] as Array<Record<string, unknown>>;

    const resp = await fetchJsonWithTimeout(
      `${HEARTHIS_API_BASE}/search/?t=${encodeURIComponent(q)}&count=${Math.min(Math.max(limit, 4), 20)}`,
      6000
    );
    if (resp.status === 429) {
      hearthisCooldownUntil = Date.now() + HEARTHIS_COOLDOWN_MS;
      return [] as Array<Record<string, unknown>>;
    }
    if (!resp.ok || !Array.isArray(resp.data)) {
      if (resp.data && typeof resp.data === 'object' && (resp.data as { success?: boolean }).success === false) {
        hearthisCooldownUntil = Date.now() + HEARTHIS_COOLDOWN_MS;
      }
      return [] as Array<Record<string, unknown>>;
    }

    const today = new Date().toISOString().slice(0, 10);
    const tracks: Array<Record<string, unknown>> = [];
    for (const raw of resp.data as Array<{
      id?: string;
      title?: string;
      duration?: string | number;
      genre?: string;
      bpm?: string | number;
      stream_url?: string;
      download_url?: string;
      downloadable?: string;
      artwork_url?: string;
      thumb_hires?: string;
      thumb?: string;
      playback_count?: string | number;
      release_date?: string;
      user?: { username?: string };
    }>) {
      const id = String(raw?.id || '').trim();
      const rawTitle = String(raw?.title || '').trim();
      const durationSec = Math.round(Number(raw?.duration || 0));
      if (!id || !rawTitle || (durationSec > 0 && durationSec < 25)) continue;
      // Skip ultra-long multi-hour DJ podcasts when resolving single tracks cleanly
      if (durationSec > 1800) continue;

      const directDownload =
        raw.downloadable === '1' ? safeHttpsUrl(raw.download_url) : undefined;
      const streamUrl = directDownload || safeHttpsUrl(raw.stream_url);
      if (!streamUrl) continue;

      const art =
        safeHttpsUrl(raw.artwork_url) ||
        safeHttpsUrl(raw.thumb_hires) ||
        safeHttpsUrl(raw.thumb);
      const userArtist = String(raw.user?.username || '').trim();
      const split = rawTitle.split(/\s+[-–—]\s+/);
      const artist =
        split.length >= 2 && split[0].length >= 2 && split[0].length <= 42
          ? split[0].trim()
          : userArtist || 'HearThis Artist';
      const title =
        split.length >= 2 && split[0].length >= 2 && split[0].length <= 42
          ? split.slice(1).join(' - ').trim()
          : rawTitle;
      const bpmNum = Number(raw.bpm || 0);
      const yearMatch = String(raw.release_date || '').match(/\d{4}/);

      tracks.push({
        id: `ht-${id}`,
        title: title || rawTitle,
        artist,
        album: raw.genre ? `${raw.genre} · HearThis` : 'HearThis.at',
        durationSec: durationSec > 0 ? durationSec : 210,
        source: 'hearthis',
        playable: true,
        streamUrl,
        formatLabel: directDownload ? 'HearThis · Direct MP3' : 'HearThis · Full Stream',
        genre: String(raw.genre || 'Electronic').trim() || 'Electronic',
        bpm: Number.isFinite(bpmNum) && bpmNum > 40 && bpmNum < 240 ? Math.round(bpmNum) : undefined,
        year: yearMatch ? Number(yearMatch[0]) : undefined,
        plays: Number(raw.playback_count || 0),
        addedAt: today,
        artwork: {
          imageUrl: art,
          palette: ['#13101a', '#4a1c36', '#F06078'] as [string, string, string],
          motif: deterministicMotif(id),
          monogram: (artist[0] || rawTitle[0] || 'H').toUpperCase(),
        },
      });
      if (tracks.length >= limit) break;
    }

    if (tracks.length > 0) hearthisCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };

  app.get('/api/hearthis/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 10, 20);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchHearThisTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });

  // ── 15e. Free Music Archive & Netlabels (Archive.org curated CC collections) ──
  const fetchFmaArchiveTracksServer = async (q: string, limit: number) => {
    const cacheKey = `fma:${q.toLowerCase()}:${limit}`;
    const cached = fmaCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks as Array<Record<string, unknown>>;

    const safeToken = q.replace(/["\\():\[\]{}^~*?!&|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!safeToken) return [] as Array<Record<string, unknown>>;

    const fq = `collection:(freemusicarchive OR netlabels) AND (${safeToken})`;
    const url =
      `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(fq)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&sort[]=downloads+desc&rows=${Math.min(limit, 8)}&output=json`;
    const resp = await fetchJsonWithTimeout(url, 6000);
    if (!resp.ok) return [] as Array<Record<string, unknown>>;
    const docs = ((resp.data as {
      response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[]; downloads?: number }> };
    })?.response?.docs ?? []).slice(0, Math.min(limit, 6));

    const today = new Date().toISOString().slice(0, 10);
    const metaItems = await Promise.allSettled(
      docs.map(async (doc) => {
        if (!doc.identifier) return null;
        const mResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(doc.identifier)}/files`, 4500);
        if (!mResp.ok) return null;
        const files = ((mResp.data as { result?: Array<{ name?: string; title?: string; length?: string; size?: string }> })?.result ?? []);
        const bestFile = pickBestArchiveAudioFile(files, safeToken);
        if (!bestFile?.name) return null;
        const streamUrl = safeHttpsUrl(encodeArchivePath(doc.identifier, bestFile.name));
        if (!streamUrl) return null;
        const creator = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator || 'Free Music Archive';
        const rawLen = Number(bestFile.length || 0);
        const durSec = Number.isFinite(rawLen) && rawLen > 20 ? Math.round(rawLen) : parseMmSsDuration(String(bestFile.length || '')) || 210;
        const ext = (bestFile.name.match(ARCHIVE_AUDIO_EXT_REGEX)?.[1] || 'MP3').toUpperCase().replace('OGA', 'OGG');
        const cleanFileTitle = String(bestFile.title || doc.title || bestFile.name).trim();
        return {
          id: `fma-${doc.identifier}-${bestFile.name.replace(/[^a-z0-9]/gi, '').slice(-8)}`,
          title: cleanFileTitle.slice(0, 120),
          artist: String(creator).trim().slice(0, 100),
          album: 'Free Music Archive',
          durationSec: durSec,
          source: 'fma',
          playable: true,
          streamUrl,
          formatLabel: `FMA · ${ext}`,
          genre: 'Creative Commons',
          plays: Number(doc.downloads || 0),
          addedAt: today,
          artwork: {
            imageUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
            palette: ['#101818', '#1d3c36', '#70d69c'] as [string, string, string],
            motif: deterministicMotif(doc.identifier),
            monogram: String(doc.title || 'FM').slice(0, 2).toUpperCase(),
          },
        };
      })
    );

    const tracks = metaItems
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter(Boolean) as Array<Record<string, unknown>>;
    if (tracks.length > 0) fmaCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };

  app.get('/api/fma/search', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 15);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchFmaArchiveTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });

  // ── 15f. Unified multi-provider downloadable audio search (/api/audio/resolve) ──
  app.get('/api/audio/resolve', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 36, 60);
    const includePreviews = req.query.includePreviews !== 'false' && req.query.previews !== '0';
    if (!q) {
      res.json({ tracks: [], providers: {}, online: true });
      return;
    }

    const perProvider = Math.max(5, Math.min(8, Math.ceil(limit / 4)));
    const today = new Date().toISOString().slice(0, 10);

    const searchOpenverse = async () => {
      const ovKey = `ov:res:${q.toLowerCase()}:${perProvider}`;
      const cachedOv = openverseCache.get(ovKey);
      if (cachedOv && Array.isArray(cachedOv.tracks)) {
        return cachedOv.tracks as Array<Record<string, unknown>>;
      }
      if (Date.now() < openverseCooldownUntil) return [] as Array<Record<string, unknown>>;

      const resp = await fetchJsonWithTimeout(
        `${OPENVERSE_API_BASE}/audio/?q=${encodeURIComponent(q)}&category=music&page_size=${perProvider}`,
        6000
      );
      if (resp.status === 429) {
        openverseCooldownUntil = Date.now() + OPENVERSE_COOLDOWN_MS;
        return [] as Array<Record<string, unknown>>;
      }
      if (!resp.ok) return [] as Array<Record<string, unknown>>;
      const results = ((resp.data as { results?: Array<Record<string, unknown>> })?.results ?? []);
      const tracks = results
        .map((item) => {
          const url = safeHttpsUrl(item.url);
          const id = String(item.id || '').trim();
          const title = String(item.title || '').trim();
          const durSec = Math.round(Math.max(0, Number(item.duration || 0)) / 1000);
          if (!url || !id || !title || (durSec > 0 && durSec < 25)) return null;
          // Keep Jamendo strictly stream-only (never offered for offline downloads)
          try {
            const host = new URL(url).hostname.toLowerCase();
            if (host === 'jamendo.com' || host.endsWith('.jamendo.com')) return null;
          } catch {
            return null;
          }
          const ft = String(item.filetype || 'MP3').toUpperCase();
          return {
            id: `ov-${id}`,
            title,
            artist: String(item.creator || 'Independent Artist').trim(),
            album: String(item.source || 'Openverse Collection').trim(),
            durationSec: durSec || 180,
            source: 'openverse',
            playable: true,
            streamUrl: url,
            formatLabel: `${String(item.license || 'CC').toUpperCase()} ${ft}`.trim(),
            genre: 'Creative Commons',
            plays: 0,
            addedAt: today,
            artwork: {
              imageUrl: safeHttpsUrl(item.thumbnail),
              palette: ['#1d111a', '#D01840', '#F06078'] as [string, string, string],
              motif: deterministicMotif(id),
              monogram: title.slice(0, 2).toUpperCase(),
            },
          };
        })
        .filter(Boolean) as Array<Record<string, unknown>>;
      if (tracks.length > 0) openverseCache.set(ovKey, { tracks, online: true });
      return tracks;
    };

    const searchCcmixter = async () => {
      const resp = await fetch(
        `${CCMIXTER_API_BASE}?f=json&limit=${perProvider}&search=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': VESPER_USER_AGENT }, signal: AbortSignal.timeout(6000) }
      );
      if (!resp.ok) return [] as Array<Record<string, unknown>>;
      const rawText = await resp.text();
      const rawArr = JSON.parse(rawText) as Array<{
        upload_id?: number;
        upload_name?: string;
        user_real_name?: string;
        user_name?: string;
        license_name?: string;
        files?: Array<{
          download_url?: string;
          file_format_info?: { 'format-name'?: string; ps?: string };
        }>;
      }>;
      if (!Array.isArray(rawArr)) return [] as Array<Record<string, unknown>>;
      return rawArr
        .map((item) => {
          const mp3 = (item.files ?? []).find((f) => {
            const url = String(f.download_url || '').toLowerCase();
            return url.startsWith('https://ccmixter.org/content/') && url.endsWith('.mp3');
          });
          if (!mp3?.download_url || !item.upload_id || !item.upload_name) return null;
          const ps = String(mp3.file_format_info?.ps || '').split(':').map(Number);
          const durSec =
            ps.length === 2 && ps.every((n) => Number.isFinite(n) && n >= 0)
              ? ps[0] * 60 + ps[1]
              : ps.length === 3 && ps.every((n) => Number.isFinite(n) && n >= 0)
              ? ps[0] * 3600 + ps[1] * 60 + ps[2]
              : 180;
          if (durSec > 0 && durSec < 25) return null;
          return {
            id: `ccm-${item.upload_id}`,
            title: item.upload_name.trim(),
            artist: String(item.user_real_name || item.user_name || 'ccMixter Artist').trim(),
            album: 'ccMixter',
            durationSec: durSec,
            source: 'ccmixter',
            playable: true,
            streamUrl: `/api/ccmixter/stream?url=${encodeURIComponent(mp3.download_url)}`,
            formatLabel: `${String(item.license_name || 'CC').slice(0, 12)} MP3`,
            genre: 'Creative Commons',
            plays: 0,
            addedAt: today,
            artwork: {
              palette: ['#181020', '#502878', '#F06078'] as [string, string, string],
              motif: deterministicMotif(String(item.upload_id)),
              monogram: item.upload_name.slice(0, 2).toUpperCase(),
            },
          };
        })
        .filter(Boolean) as Array<Record<string, unknown>>;
    };

    const searchArchive = async () => {
      const escaped = q.replace(/["'\\():\[\]{}^~*?!&|]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!escaped) return [] as Array<Record<string, unknown>>;
      const cacheKey = `arcres:${escaped.toLowerCase()}:${perProvider}`;
      const cached = archiveCache.get(cacheKey);
      if (cached && Array.isArray(cached.tracks)) return cached.tracks as Array<Record<string, unknown>>;

      const aq = `(mediatype:audio OR mediatype:etree) AND (title:(${escaped}) OR creator:(${escaped}) OR (${escaped}))`;
      const url = `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(aq)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&sort[]=downloads+desc&rows=${perProvider}&output=json`;
      const resp = await fetchJsonWithTimeout(url, 6000);
      if (!resp.ok) return [] as Array<Record<string, unknown>>;
      const docs = ((resp.data as { response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[]; downloads?: number }> } })?.response?.docs ?? []);
      const metaItems = await Promise.allSettled(
        docs.slice(0, Math.min(5, perProvider)).map(async (doc) => {
          if (!doc.identifier) return null;
          const mResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(doc.identifier)}/files`, 4500);
          if (!mResp.ok) return null;
          const files = ((mResp.data as { result?: Array<{ name?: string; title?: string; format?: string; length?: string; size?: string }> })?.result ?? []);
          const bestFile = pickBestArchiveAudioFile(files, escaped);
          if (!bestFile?.name) return null;
          const streamUrl = safeHttpsUrl(encodeArchivePath(doc.identifier, bestFile.name));
          if (!streamUrl) return null;
          const creator = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator || 'Internet Archive';
          const rawLen = Number(bestFile.length || 0);
          const durSec = Number.isFinite(rawLen) && rawLen > 20 ? Math.round(rawLen) : parseMmSsDuration(String(bestFile.length || '')) || 240;
          const ext = (bestFile.name.match(ARCHIVE_AUDIO_EXT_REGEX)?.[1] || 'MP3').toUpperCase().replace('OGA', 'OGG');
          return {
            id: `arc-${doc.identifier}-${bestFile.name.replace(/[^a-z0-9]/gi, '').slice(-10)}`,
            title: String(doc.title || bestFile.title || bestFile.name).trim(),
            artist: String(creator).trim(),
            album: 'Internet Archive',
            durationSec: durSec,
            source: 'archive',
            playable: true,
            streamUrl,
            formatLabel: `Archive · ${ext}`,
            genre: 'Archive',
            plays: Number(doc.downloads || 0),
            addedAt: today,
            artwork: {
              imageUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
              palette: ['#121216', '#2c303a', '#F06078'] as [string, string, string],
              motif: deterministicMotif(doc.identifier),
              monogram: String(doc.title || 'IA').slice(0, 2).toUpperCase(),
            },
          };
        })
      );
      const tracks = metaItems
        .map((r) => (r.status === 'fulfilled' ? r.value : null))
        .filter(Boolean) as Array<Record<string, unknown>>;
      if (tracks.length > 0) archiveCache.set(cacheKey, { tracks, online: true });
      return tracks;
    };

    const searchItunes = async () => {
      if (!includePreviews) return [] as Array<Record<string, unknown>>;
      const resp = await fetchJsonWithTimeout(
        `${ITUNES_API_BASE}?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${perProvider}`,
        5000
      );
      if (!resp.ok) return [] as Array<Record<string, unknown>>;
      const items = ((resp.data as { results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        previewUrl?: string;
        artworkUrl100?: string;
        trackTimeMillis?: number;
        primaryGenreName?: string;
      }> })?.results ?? []);
      return items
        .map((item) => {
          const previewUrl = safeHttpsUrl(item.previewUrl);
          if (!previewUrl || !item.trackId || !item.trackName) return null;
          const art = safeHttpsUrl(item.artworkUrl100?.replace('100x100bb', '600x600bb'));
          return {
            id: `itv-${item.trackId}`,
            title: item.trackName.trim(),
            artist: String(item.artistName || 'Artist').trim(),
            album: String(item.collectionName || 'Single').trim(),
            durationSec: 30,
            fullDurationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : undefined,
            source: 'preview',
            playable: true,
            isPreview: true,
            streamUrl: previewUrl,
            formatLabel: 'iTunes · 30s Preview',
            genre: item.primaryGenreName || 'Pop',
            plays: 0,
            addedAt: today,
            artwork: {
              imageUrl: art,
              palette: ['#181014', '#4a1b2a', '#F06078'] as [string, string, string],
              motif: deterministicMotif(String(item.trackId)),
              monogram: item.trackName.slice(0, 2).toUpperCase(),
            },
          };
        })
        .filter(Boolean) as Array<Record<string, unknown>>;
    };

    const searchDeezer = async () => {
      if (!includePreviews || Date.now() < deezerCooldownUntil) return [] as Array<Record<string, unknown>>;
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(q)}&limit=${perProvider}`
      );
      if (!resp.ok) return [] as Array<Record<string, unknown>>;
      const data = ((resp.data as { data?: DeezerTrackRaw[] })?.data ?? []);
      return data.map(mapDeezerTrack).filter(Boolean) as Array<Record<string, unknown>>;
    };

    // Jamendo is strictly stream-only (never returned by the offline download resolver).
    const [audRes, htRes, arcRes, fmaRes, ovRes, ccmRes, wikiRes, itvRes, dzRes] = await Promise.allSettled([
      fetchAudiusTracksServer(q, perProvider),
      fetchHearThisTracksServer(q, perProvider),
      searchArchive(),
      fetchFmaArchiveTracksServer(q, Math.max(3, Math.ceil(perProvider / 2))),
      searchOpenverse(),
      searchCcmixter(),
      fetchWikimediaTracksServer(q, Math.max(4, perProvider)),
      searchItunes(),
      searchDeezer(),
    ]);

    const unwrap = (r: PromiseSettledResult<Array<Record<string, unknown>>>) =>
      r.status === 'fulfilled' ? r.value : [];

    const queryTokens = q
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    const scoreBucketItem = (item: Record<string, unknown>): number => {
      const hay = `${String(item.artist || '')} ${String(item.title || '')}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ');
      let s = 0;
      for (const tok of queryTokens) {
        if (hay.includes(tok)) s += 20;
      }
      const dur = Number(item.durationSec || 0);
      if (dur >= 60 && dur <= 600) s += 5;
      if (/\b(karaoke|tribute|type\s*beat|slowed|reverb|nightcore|sped\s*up|parody)\b/i.test(String(item.title || ''))) {
        s -= 25;
      }
      return s;
    };

    const sortBucket = (items: Array<Record<string, unknown>>) =>
      [...items].sort((a, b) => scoreBucketItem(b) - scoreBucketItem(a));

    const buckets = {
      audius: sortBucket(unwrap(audRes)),
      hearthis: sortBucket(unwrap(htRes)),
      fma: sortBucket(unwrap(fmaRes)),
      archive: sortBucket(unwrap(arcRes)),
      openverse: sortBucket(unwrap(ovRes)),
      ccmixter: sortBucket(unwrap(ccmRes)),
      wikimedia: sortBucket(unwrap(wikiRes)),
      itunes: sortBucket(unwrap(itvRes)),
      deezer: sortBucket(unwrap(dzRes)),
    };

    // Tier 1 (Best Full Audio) -> Tier 2 (Catalog Fallbacks) -> Tier 3 (30s Previews),
    // taking top N from each tier first so no single noisy bucket crowds out fallbacks.
    const orderedKeys = [
      'audius',
      'hearthis',
      'fma',
      'archive',
      'openverse',
      'ccmixter',
      'wikimedia',
      'itunes',
      'deezer',
    ] as const;

    const seen = new Set<string>();
    const combined: Array<Record<string, unknown>> = [];
    const tierCapPerProvider = Math.max(3, Math.ceil(limit / 8));
    for (const key of orderedKeys) {
      let added = 0;
      for (const item of buckets[key]) {
        if (added >= tierCapPerProvider) break;
        const u = String(item.streamUrl || '');
        if (!u || seen.has(u)) continue;
        seen.add(u);
        combined.push(item);
        added += 1;
      }
    }
    if (combined.length < limit) {
      for (const key of orderedKeys) {
        for (const item of buckets[key]) {
          if (combined.length >= limit) break;
          const u = String(item.streamUrl || '');
          if (!u || seen.has(u)) continue;
          seen.add(u);
          combined.push(item);
        }
      }
    }

    const providers = {
      audius: buckets.audius.length,
      hearthis: buckets.hearthis.length,
      fma: buckets.fma.length,
      archive: buckets.archive.length,
      openverse: buckets.openverse.length,
      ccmixter: buckets.ccmixter.length,
      wikimedia: buckets.wikimedia.length,
      itunes: buckets.itunes.length,
      deezer: buckets.deezer.length,
    };

    res.json({ tracks: combined.slice(0, limit), providers, online: true });
  });

  // ── 16. SSRF-safe audio download proxy for device file saves & IndexedDB offline caching ─
  const assertSafePublicHttpsUrl = async (rawUrl: string): Promise<URL> => {
    const parsed = validatePublicHttpsUrlSyntax(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (isIpLiteralAddress(host)) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error('Blocked private or reserved IP address.');
      }
      return parsed;
    }
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
      throw new Error('Blocked resolved private IP address.');
    }
    return parsed;
  };

  const ALLOWED_DOWNLOAD_MIMES = [
    'audio/',
    'application/ogg',
    'application/flac',
    'application/x-flac',
    'application/mp4',
    'application/octet-stream',
    'binary/octet-stream',
    'video/mp4',
    'video/webm',
  ];
  const REJECTED_DOWNLOAD_MIMES = ['text/html', 'application/json', 'text/plain', 'application/xml', 'text/xml'];

  app.get('/api/audio/download', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    const rawFilename = String(req.query.filename || 'vesper-track.mp3').trim();
    const safeFilename =
      rawFilename
        .replace(/[\r\n"\\/:*?<>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120) || 'vesper-track.mp3';

    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).json({ error: 'Invalid audio download URL.' });
      return;
    }

    if (isAllowedJamendoMediaHost(rawUrl) || rawUrl.startsWith('/api/jamendo/')) {
      res.status(403).json({ error: 'Jamendo tracks are stream-only and cannot be downloaded or cached offline.' });
      return;
    }

    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort();
    };
    req.on('close', onClose);

    const fetchWithRedirects = async (startUrl: string): Promise<{ upstream: globalThis.Response; finalUrl: URL }> => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      for (let hop = 0; hop < 6; hop++) {
        const timeoutSignal = AbortSignal.timeout(25000);
        const signal =
          typeof AbortSignal.any === 'function'
            ? AbortSignal.any([clientAbort.signal, timeoutSignal])
            : timeoutSignal;
        const resp = await fetch(currentUrl.toString(), {
          redirect: 'manual',
          headers: {
            'User-Agent': VESPER_USER_AGENT,
            Accept: 'audio/*,*/*;q=0.8',
          },
          signal,
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) throw new Error('Redirect missing location.');
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        return { upstream: resp, finalUrl: currentUrl };
      }
      throw new Error('Too many redirects from audio source.');
    };

    try {
      let result: { upstream: globalThis.Response; finalUrl: URL };
      try {
        result = await fetchWithRedirects(rawUrl);
        if (!result.upstream.ok && result.upstream.status >= 500 && !clientAbort.signal.aborted) {
          result = await fetchWithRedirects(rawUrl);
        }
      } catch (firstErr) {
        if (clientAbort.signal.aborted) return;
        const msg = firstErr instanceof Error ? firstErr.message : '';
        if (msg.includes('Blocked') || msg.includes('HTTPS') || msg.includes('Credentials')) {
          throw firstErr;
        }
        result = await fetchWithRedirects(rawUrl);
      }

      const { upstream, finalUrl } = result;
      if (!upstream || !upstream.ok) {
        if (!res.headersSent) {
          res.status(upstream?.status === 404 ? 404 : 502).json({ error: 'Upstream audio stream unavailable.' });
        }
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const pathname = finalUrl.pathname.toLowerCase();
      const isRejectedMime = REJECTED_DOWNLOAD_MIMES.some((m) => contentType.includes(m));
      const looksAudioMime =
        ALLOWED_DOWNLOAD_MIMES.some((m) => contentType.startsWith(m)) ||
        /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(pathname);
      if (isRejectedMime || !looksAudioMime) {
        res.status(415).json({ error: 'Upstream URL does not point to downloadable audio.' });
        return;
      }

      const maxBytes = 65 * 1024 * 1024;
      const clHeader = Number(upstream.headers.get('content-length') || 0);
      if (clHeader > maxBytes) {
        res.status(413).json({ error: 'Audio file exceeds 65 MB download limit.' });
        return;
      }

      const asciiFilename =
        safeFilename
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^\x20-\x7e]+/g, ' ')
          .replace(/["\\]+/g, '')
          .replace(/\s+/g, ' ')
          .trim() || 'vesper-track.mp3';
      const utf8Filename = encodeURIComponent(safeFilename);

      const safeContentType = sanitizeMimeHeader(contentType, 'audio/mpeg');
      res.setHeader('Content-Type', safeContentType);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFilename}"; filename*=UTF-8''${utf8Filename}`
      );
      if (clHeader > 0) res.setHeader('Content-Length', String(clHeader));

      if (!upstream.body) {
        res.end();
        return;
      }
      let written = 0;
      const reader = upstream.body.getReader();
      try {
        while (true) {
          if (clientAbort.signal.aborted) {
            await reader.cancel().catch(() => {});
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            written += value.byteLength;
            if (written > maxBytes) {
              await reader.cancel().catch(() => {});
              res.destroy();
              return;
            }
            res.write(value);
          }
        }
        if (!res.writableEnded) res.end();
      } catch {
        await reader.cancel().catch(() => {});
        if (!res.writableEnded) res.end();
      }
    } catch (err) {
      if (clientAbort.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Blocked audio download URL.';
      const status = msg.includes('Blocked') || msg.includes('HTTPS') ? 403 : 400;
      if (!res.headersSent) res.status(status).json({ error: msg });
      else res.end();
    } finally {
      req.off('close', onClose);
    }
  });

  // Same-origin Range-capable audio proxy so CORS-restricted remote audio CDNs work cleanly with Web Audio EQ & Live Decks
  app.get('/api/audio/stream', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).end();
      return;
    }

    const rangeHeader =
      typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range)
        ? req.headers.range
        : null;

    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort();
    };
    req.on('close', onClose);

    const fetchWithRedirects = async (startUrl: string): Promise<{ upstream: globalThis.Response; finalUrl: URL }> => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      for (let hop = 0; hop < 6; hop++) {
        const timeoutSignal = AbortSignal.timeout(20000);
        const signal =
          typeof AbortSignal.any === 'function'
            ? AbortSignal.any([clientAbort.signal, timeoutSignal])
            : timeoutSignal;
        const headers: Record<string, string> = {
          'User-Agent': VESPER_USER_AGENT,
          Accept: 'audio/*,*/*;q=0.8',
        };
        if (rangeHeader) headers.Range = rangeHeader;

        const resp = await fetch(currentUrl.toString(), {
          redirect: 'manual',
          headers,
          signal,
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) throw new Error('Redirect missing location.');
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        return { upstream: resp, finalUrl: currentUrl };
      }
      throw new Error('Too many redirects from audio source.');
    };

    try {
      const { upstream, finalUrl } = await fetchWithRedirects(rawUrl);
      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        if (!res.headersSent) {
          res.status(upstream?.status === 404 ? 404 : 502).end();
        }
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const pathname = finalUrl.pathname.toLowerCase();
      const isRejectedMime = REJECTED_DOWNLOAD_MIMES.some((m) => contentType.includes(m));
      const looksAudioMime =
        ALLOWED_DOWNLOAD_MIMES.some((m) => contentType.startsWith(m)) ||
        /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(pathname);
      if (isRejectedMime || !looksAudioMime) {
        res.status(415).end();
        return;
      }

      res.status(upstream.status);
      const safeStreamType = sanitizeMimeHeader(contentType, 'audio/mpeg');
      res.setHeader('Content-Type', safeStreamType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);

      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      try {
        while (true) {
          if (clientAbort.signal.aborted) {
            await reader.cancel().catch(() => {});
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(value);
        }
        if (!res.writableEnded) res.end();
      } catch {
        await reader.cancel().catch(() => {});
        if (!res.writableEnded) res.end();
      }
    } catch (err) {
      if (clientAbort.signal.aborted) return;
      const msg = err instanceof Error ? err.message : '';
      const status = msg.includes('Blocked') || msg.includes('HTTPS') ? 403 : 502;
      if (!res.headersSent) res.status(status).end();
      else res.end();
    } finally {
      req.off('close', onClose);
    }
  });

  // ── 16b. Safe Artwork Proxy & Multi-Provider Cover Lookup (LRU cache + dedupe + retry) ─
  const ALLOWED_ARTWORK_MIME_RE =
    /^image\/(jpeg|jpg|png|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon)\b/i;
  const artworkLookupCache = new Map<string, { imageUrl: string; provider: 'deezer' | 'itunes' | 'coverartarchive'; expiresAt: number }>();

  interface CachedArtworkEntry {
    buffer: Buffer;
    contentType: string;
    expiresAt: number;
  }
  type ArtworkProxyResult =
    | { ok: true; entry: CachedArtworkEntry }
    | { ok: false; status: number };

  const ARTWORK_PROXY_CACHE_MAX_ENTRIES = 120;
  const ARTWORK_PROXY_CACHE_MAX_BYTES = 16 * 1024 * 1024;
  const ARTWORK_PROXY_CACHE_TTL_MS = 20 * 60 * 1000;
  const ARTWORK_PROXY_MAX_SINGLE_BYTES = 5 * 1024 * 1024;
  const artworkProxyCache = new Map<string, CachedArtworkEntry>();
  let artworkProxyCacheBytes = 0;
  const inflightArtworkFetches = new Map<string, Promise<ArtworkProxyResult>>();

  const getCachedArtwork = (url: string): CachedArtworkEntry | null => {
    const entry = artworkProxyCache.get(url);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      artworkProxyCache.delete(url);
      artworkProxyCacheBytes -= entry.buffer.byteLength;
      return null;
    }
    // Refresh LRU order
    artworkProxyCache.delete(url);
    artworkProxyCache.set(url, entry);
    return entry;
  };

  const setCachedArtwork = (url: string, buffer: Buffer, contentType: string): CachedArtworkEntry => {
    const entry: CachedArtworkEntry = {
      buffer,
      contentType,
      expiresAt: Date.now() + ARTWORK_PROXY_CACHE_TTL_MS,
    };
    const existing = artworkProxyCache.get(url);
    if (existing) {
      artworkProxyCacheBytes -= existing.buffer.byteLength;
      artworkProxyCache.delete(url);
    }
    while (
      artworkProxyCache.size >= ARTWORK_PROXY_CACHE_MAX_ENTRIES ||
      (artworkProxyCacheBytes + buffer.byteLength > ARTWORK_PROXY_CACHE_MAX_BYTES &&
        artworkProxyCache.size > 0)
    ) {
      const oldestKey = artworkProxyCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = artworkProxyCache.get(oldestKey);
      artworkProxyCache.delete(oldestKey);
      if (oldest) artworkProxyCacheBytes -= oldest.buffer.byteLength;
    }
    if (buffer.byteLength <= ARTWORK_PROXY_CACHE_MAX_BYTES) {
      artworkProxyCache.set(url, entry);
      artworkProxyCacheBytes += buffer.byteLength;
    }
    return entry;
  };

  const fetchArtworkWithRetry = async (startUrl: string): Promise<ArtworkProxyResult> => {
    const fetchOnce = async (): Promise<ArtworkProxyResult & { retryable?: boolean }> => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      let upstream: globalThis.Response | null = null;
      let finalUrl = currentUrl;

      for (let hop = 0; hop < 5; hop++) {
        const resp = await fetch(currentUrl.toString(), {
          redirect: 'manual',
          headers: {
            'User-Agent': VESPER_USER_AGENT,
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) return { ok: false, status: 502 };
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        upstream = resp;
        finalUrl = currentUrl;
        break;
      }

      if (!upstream) return { ok: false, status: 502 };
      if (!upstream.ok) {
        const retryable =
          upstream.status === 408 ||
          upstream.status === 429 ||
          upstream.status === 502 ||
          upstream.status === 503 ||
          upstream.status === 504;
        return {
          ok: false,
          status: upstream.status === 404 ? 404 : 502,
          retryable,
        };
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase().trim();
      const pathname = finalUrl.pathname.toLowerCase();
      const isSvgOrText =
        contentType.includes('svg') ||
        contentType.includes('html') ||
        contentType.includes('json') ||
        contentType.includes('xml') ||
        contentType.startsWith('text/');
      const isRasterMime =
        ALLOWED_ARTWORK_MIME_RE.test(contentType) ||
        ((contentType === '' || contentType.startsWith('application/octet-stream')) &&
          /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(pathname));

      if (isSvgOrText || !isRasterMime) return { ok: false, status: 415 };

      const clHeader = Number(upstream.headers.get('content-length') || 0);
      if (clHeader > ARTWORK_PROXY_MAX_SINGLE_BYTES) return { ok: false, status: 413 };
      if (!upstream.body) return { ok: false, status: 404 };

      const chunks: Uint8Array[] = [];
      let total = 0;
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > ARTWORK_PROXY_MAX_SINGLE_BYTES) {
              await reader.cancel().catch(() => {});
              return { ok: false, status: 413 };
            }
            chunks.push(value);
          }
        }
      } catch {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 502, retryable: true };
      }

      if (total === 0) return { ok: false, status: 404 };

      // Skip caching/serving YouTube's tiny 120x90 gray placeholder JPEG
      const isYtHighRes =
        /i\.ytimg\.com$/i.test(finalUrl.hostname) &&
        /\/(?:maxresdefault|sddefault)\.jpg$/i.test(finalUrl.pathname);
      if (isYtHighRes && total < 2000) {
        return { ok: false, status: 404 };
      }

      const resolvedContentType = ALLOWED_ARTWORK_MIME_RE.test(contentType)
        ? sanitizeMimeHeader(contentType, 'image/jpeg')
        : 'image/jpeg';
      const entry = setCachedArtwork(startUrl, Buffer.concat(chunks), resolvedContentType);
      return { ok: true, entry };
    };

    try {
      const first = await fetchOnce();
      if (first.ok || !first.retryable) return first;
      await new Promise((resolve) => setTimeout(resolve, 350));
      return await fetchOnce();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const status =
        msg.includes('Blocked') || msg.includes('HTTPS') || msg.includes('Credentials') ? 403 : 502;
      return { ok: false, status };
    }
  };

  app.get('/api/artwork/proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(400).end();
      return;
    }

    const skipCache = Boolean(req.query._vr);
    if (!skipCache) {
      const cached = getCachedArtwork(rawUrl);
      if (cached) {
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Content-Length', String(cached.buffer.byteLength));
        res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.send(cached.buffer);
        return;
      }
    }

    let pending = inflightArtworkFetches.get(rawUrl);
    if (!pending) {
      pending = fetchArtworkWithRetry(rawUrl).finally(() => {
        inflightArtworkFetches.delete(rawUrl);
      });
      inflightArtworkFetches.set(rawUrl, pending);
    }

    const result = await pending;
    if (res.writableEnded) return;
    if (!result.ok) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.status).end();
      return;
    }

    res.setHeader('Content-Type', result.entry.contentType);
    res.setHeader('Content-Length', String(result.entry.buffer.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.send(result.entry.buffer);
  });

  app.get('/api/artwork/lookup', async (req: Request, res: Response) => {
    const rawTitle = sanitizeQuery(req.query.title);
    const rawArtist = sanitizeQuery(req.query.artist);
    const rawQuery = sanitizeQuery(req.query.q);

    const cleanPart = (text: string) =>
      text
        .replace(/\(feat\.[^)]*\)|\[feat\.[^\]]*\]/gi, ' ')
        .replace(/\((?:official\s*(?:audio|video|music\s*video|lyric\s*video)?|lyrics?|hd|4k)\)/gi, ' ')
        .replace(/\[(?:official[^\]]*|lyrics?)\]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const cleanTitle = cleanPart(rawTitle);
    const cleanArtist = cleanPart(rawArtist);
    const query = rawQuery || [cleanArtist, cleanTitle].filter(Boolean).join(' ').trim();

    if (!query) {
      res.json({ imageUrl: null });
      return;
    }

    const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${query.toLowerCase()}`;
    const cached = artworkLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ imageUrl: cached.imageUrl, provider: cached.provider, cached: true });
      return;
    }

    const scoreCandidate = (candTitle: string, candArtist: string): number => {
      const nt = candTitle.toLowerCase();
      const na = candArtist.toLowerCase();
      let score = 0;
      if (cleanTitle) {
        const ct = cleanTitle.toLowerCase();
        if (nt === ct) score += 6;
        else if (nt.includes(ct) || ct.includes(nt)) score += 3;
      }
      if (cleanArtist) {
        const ca = cleanArtist.toLowerCase();
        const primary = ca.split(/[,&]|feat\./i)[0]?.trim() || ca;
        if (na === ca) score += 5;
        else if (na.includes(primary) || primary.includes(na)) score += 3;
      }
      return score;
    };

    try {
      // 1. Try Deezer official square track art (500px / 1000px CDN)
      const deezerQuery =
        cleanArtist && cleanTitle ? `artist:"${cleanArtist}" track:"${cleanTitle}"` : query;
      const deezerResp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(deezerQuery)}&limit=6`
      );
      if (deezerResp.ok) {
        const rows = ((deezerResp.data as { data?: DeezerTrackRaw[] })?.data ?? [])
          .map(mapDeezerTrack)
          .filter((t): t is NonNullable<ReturnType<typeof mapDeezerTrack>> => Boolean(t?.artwork?.imageUrl));
        if (rows.length > 0) {
          rows.sort(
            (a, b) => scoreCandidate(b.title, b.artist) - scoreCandidate(a.title, a.artist)
          );
          const best = rows[0];
          const bestScore = scoreCandidate(best.title, best.artist);
          if (!cleanTitle || bestScore >= 3) {
            const imageUrl = best.artwork.imageUrl!;
            artworkLookupCache.set(cacheKey, {
              imageUrl,
              provider: 'deezer',
              expiresAt: Date.now() + 6 * 60 * 60 * 1000,
            });
            res.json({ imageUrl, provider: 'deezer' });
            return;
          }
        }
      }

      // 2. Fallback to iTunes Search API (reliable high-res 600x600 square covers without strict 429 burst limits)
      const itunesResp = await fetchJsonWithTimeout(
        `${ITUNES_API_BASE}?term=${encodeURIComponent(query)}&media=music&entity=song&limit=8`,
        5500
      );
      if (itunesResp.ok) {
        const items =
          ((itunesResp.data as {
            results?: Array<{
              trackName?: string;
              artistName?: string;
              artworkUrl100?: string;
              artworkUrl60?: string;
            }>;
          })?.results ?? []);
        const scored = items
          .map((item) => {
            const rawArt = item.artworkUrl100 || item.artworkUrl60;
            const upgraded = rawArt
              ? rawArt.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, '/600x600bb.$1')
              : '';
            const safeArt = safeHttpsUrl(upgraded);
            if (!safeArt) return null;
            return {
              imageUrl: safeArt,
              score: scoreCandidate(item.trackName || '', item.artistName || ''),
            };
          })
          .filter((x): x is { imageUrl: string; score: number } => Boolean(x))
          .sort((a, b) => b.score - a.score);

        if (scored.length > 0 && (!cleanTitle || scored[0].score >= 2)) {
          const imageUrl = scored[0].imageUrl;
          artworkLookupCache.set(cacheKey, {
            imageUrl,
            provider: 'itunes',
            expiresAt: Date.now() + 6 * 60 * 60 * 1000,
          });
          res.json({ imageUrl, provider: 'itunes' });
          return;
        }
      }

      // 3. Archival fallback: MusicBrainz release lookup -> Cover Art Archive front-500
      if (cleanArtist && cleanTitle) {
        const mbQuery = `artist:"${cleanArtist.replace(/"/g, '')}" AND recording:"${cleanTitle.replace(/"/g, '')}"`;
        const mbResp = await fetchMusicBrainzJson(
          `${MUSICBRAINZ_API_BASE}/recording/?query=${encodeURIComponent(mbQuery)}&limit=3&fmt=json`
        );
        if (mbResp.ok) {
          const recs =
            ((mbResp.data as {
              recordings?: Array<{
                title?: string;
                releases?: Array<{ id?: string; title?: string }>;
              }>;
            })?.recordings ?? []);
          const candidateMbids = new Set<string>();
          for (const rec of recs) {
            for (const rel of rec.releases ?? []) {
              if (rel.id && /^[0-9a-f-]{36}$/i.test(rel.id)) {
                candidateMbids.add(rel.id);
                if (candidateMbids.size >= 3) break;
              }
            }
            if (candidateMbids.size >= 3) break;
          }
          for (const mbid of candidateMbids) {
            const caaUrl = `https://coverartarchive.org/release/${encodeURIComponent(mbid)}/front-500`;
            try {
              let checkUrl = await assertSafePublicHttpsUrl(caaUrl);
              let head: globalThis.Response | null = null;
              for (let hop = 0; hop < 4; hop++) {
                const resp = await fetch(checkUrl.toString(), {
                  method: 'HEAD',
                  redirect: 'manual',
                  headers: { 'User-Agent': VESPER_USER_AGENT },
                  signal: AbortSignal.timeout(3500),
                });
                if (resp.status >= 300 && resp.status < 400) {
                  const loc = resp.headers.get('location');
                  if (!loc) break;
                  checkUrl = await assertSafePublicHttpsUrl(new URL(loc, checkUrl).toString());
                  continue;
                }
                head = resp;
                break;
              }
              if (head?.ok) {
                artworkLookupCache.set(cacheKey, {
                  imageUrl: caaUrl,
                  provider: 'coverartarchive',
                  expiresAt: Date.now() + 6 * 60 * 60 * 1000,
                });
                res.json({ imageUrl: caaUrl, provider: 'coverartarchive' });
                return;
              }
            } catch {
              // Try next candidate MBID
            }
          }
        }
      }
    } catch {
      // Non-fatal: fall through to null response (never cache failures)
    }

    res.json({ imageUrl: null });
  });

  // ── 17. Shareable Vesper Playlist Store (POST /api/playlists/share, GET /api/playlists/share/:id) ─
  const SHARED_PLAYLISTS_FILE = path.resolve(__dirname, '.vesper-shared-playlists.json');
  const MAX_SHARED_PLAYLISTS = 500;
  const sharedPlaylistsStore = new Map<string, SharedPlaylistPayload>();

  try {
    if (fs.existsSync(SHARED_PLAYLISTS_FILE)) {
      const rawDisk = JSON.parse(fs.readFileSync(SHARED_PLAYLISTS_FILE, 'utf8'));
      if (Array.isArray(rawDisk)) {
        for (const item of rawDisk) {
          const valid = sanitizeSharedPlaylistPayload(item);
          if (valid) sharedPlaylistsStore.set(valid.id, valid);
        }
      }
    }
  } catch {
    // Non-fatal: start with an empty in-memory store if file is unreadable
  }

  let shareWriteChain: Promise<void> = Promise.resolve();
  const writeJsonAtomically = (filePath: string, data: unknown): void => {
    const serialized = JSON.stringify(data);
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    shareWriteChain = shareWriteChain
      .then(async () => {
        await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
        await fs.promises.rename(tmpPath, filePath);
      })
      .catch(async () => {
        await fs.promises.unlink(tmpPath).catch(() => {});
      });
  };

  const persistSharedPlaylistsToDisk = (): void => {
    writeJsonAtomically(
      SHARED_PLAYLISTS_FILE,
      Array.from(sharedPlaylistsStore.values()).slice(-MAX_SHARED_PLAYLISTS)
    );
  };

  app.post('/api/playlists/share', express.json({ limit: '512kb' }), (req: Request, res: Response) => {
    const cleanInput = sanitizeSharedPlaylistInput(req.body);
    if (!cleanInput || cleanInput.tracks.length === 0) {
      res.status(400).json({ error: 'Add at least one track before creating a share link.' });
      return;
    }

    let shareId = `vp_${crypto.randomBytes(6).toString('base64url')}`;
    while (sharedPlaylistsStore.has(shareId)) {
      shareId = `vp_${crypto.randomBytes(6).toString('base64url')}`;
    }

    const payload: SharedPlaylistPayload = {
      id: shareId,
      createdAt: new Date().toISOString(),
      ...cleanInput,
    };

    if (sharedPlaylistsStore.size >= MAX_SHARED_PLAYLISTS) {
      const oldestKey = sharedPlaylistsStore.keys().next().value;
      if (oldestKey !== undefined) sharedPlaylistsStore.delete(oldestKey);
    }
    sharedPlaylistsStore.set(shareId, payload);
    persistSharedPlaylistsToDisk();

    res.status(201).json({ shareId, playlist: payload });
  });

  app.get('/api/playlists/share/:id', (req: Request, res: Response) => {
    const shareId = String(req.params.id || '').trim();
    if (!SHARE_ID_REGEX.test(shareId)) {
      res.status(400).json({ error: 'Invalid shared playlist ID.' });
      return;
    }
    const found = sharedPlaylistsStore.get(shareId);
    if (!found) {
      res.status(404).json({ error: 'Shared playlist link not found or expired.' });
      return;
    }
    res.json({ playlist: found });
  });

  // ── 18. Shareable Single Track Store (POST /api/tracks/share, GET /api/tracks/share/:id) ───────
  const SHARED_TRACKS_FILE = path.resolve(__dirname, '.vesper-shared-tracks.json');
  const MAX_SHARED_TRACKS = 500;
  const sharedTracksStore = new Map<string, SharedTrackPayload>();

  try {
    if (fs.existsSync(SHARED_TRACKS_FILE)) {
      const rawDisk = JSON.parse(fs.readFileSync(SHARED_TRACKS_FILE, 'utf8'));
      if (Array.isArray(rawDisk)) {
        for (const item of rawDisk) {
          const valid = sanitizeSharedTrackPayload(item);
          if (valid) sharedTracksStore.set(valid.id, valid);
        }
      }
    }
  } catch {
    // Non-fatal: start empty if unreadable
  }

  const persistSharedTracksToDisk = (): void => {
    writeJsonAtomically(
      SHARED_TRACKS_FILE,
      Array.from(sharedTracksStore.values()).slice(-MAX_SHARED_TRACKS)
    );
  };

  app.post('/api/tracks/share', express.json({ limit: '64kb' }), (req: Request, res: Response) => {
    const cleanInput = sanitizeSharedTrackInput(req.body);
    if (!cleanInput) {
      res.status(400).json({ error: 'Valid track metadata is required to create a share link.' });
      return;
    }

    let shareId = `vt_${crypto.randomBytes(6).toString('base64url')}`;
    while (sharedTracksStore.has(shareId)) {
      shareId = `vt_${crypto.randomBytes(6).toString('base64url')}`;
    }

    const payload: SharedTrackPayload = {
      id: shareId,
      createdAt: new Date().toISOString(),
      ...cleanInput,
    };

    if (sharedTracksStore.size >= MAX_SHARED_TRACKS) {
      const oldestKey = sharedTracksStore.keys().next().value;
      if (oldestKey !== undefined) sharedTracksStore.delete(oldestKey);
    }
    sharedTracksStore.set(shareId, payload);
    persistSharedTracksToDisk();

    res.status(201).json({ shareId, sharedTrack: payload });
  });

  app.get('/api/tracks/share/:id', (req: Request, res: Response) => {
    const shareId = String(req.params.id || '').trim();
    if (!SHARE_ID_REGEX.test(shareId)) {
      res.status(400).json({ error: 'Invalid shared track ID.' });
      return;
    }
    const found = sharedTracksStore.get(shareId);
    if (!found) {
      res.status(404).json({ error: 'Shared track link not found or expired.' });
      return;
    }
    res.json({ sharedTrack: found });
  });

  app.get('/api/party/exists/:code', (req: Request, res: Response) => {
    const code = String(req.params.code || '');
    res.json({ exists: partyRoomExists(code) });
  });

  // Safe JSON error handler for malformed request bodies (never leaks stack traces)
  app.use('/api', (err: unknown, _req: Request, res: Response, next: (err?: unknown) => void) => {
    if (err && typeof err === 'object' && 'status' in err && Number((err as { status?: unknown }).status) === 400) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    if (err) {
      res.status(500).json({ error: 'Request could not be processed.' });
      return;
    }
    next();
  });

  // Return 404 JSON for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const httpServer = http.createServer(app);
  httpServer.requestTimeout = 35_000;
  httpServer.headersTimeout = 15_000;
  httpServer.keepAliveTimeout = 65_000;
  attachPartyWebSocketServer(httpServer);

  // Serve Vite dev middleware in development or built static dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer,
          path: '/__vite_hmr',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vesper server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Vesper server:', err);
  process.exit(1);
});
