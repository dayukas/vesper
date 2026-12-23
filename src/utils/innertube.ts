import type { ArtworkVariant, Track } from '../types/music';
import { MAX_CURATED_TRACK_SEC } from './officialArtwork';
import { isCleanMusicTrack } from './trackQuality';

const MOTIFS: ArtworkVariant['motif'][] = ['waves', 'prism', 'rings', 'horizon', 'grid', 'bars'];

function deterministicMotif(seed: string): ArtworkVariant['motif'] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

export function parseMmSsDuration(raw: string | undefined | null): number {
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!/^\d{1,3}(?::\d{2}){1,2}$/.test(trimmed)) return 0;
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function upgradeInnertubeThumbUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return undefined;
  return rawUrl
    .replace(/=w\d+-h\d+([^&]*)$/i, '=w544-h544$1')
    .replace(/=s\d+([^&]*)$/i, '=s544$1');
}

function cleanVideoTitleAndArtist(
  rawTitle: string,
  channelTitle = ''
): { artist: string; title: string } {
  const cleanedChannel = channelTitle
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();

  const stripped = rawTitle
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|hd|4k|hq|visualizer|mv|prod\.?[^\)\]]*)[\)\]]/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();

  const match = stripped.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
  if (match) {
    const artist = match[1].trim();
    const title = match[2].trim();
    if (artist.length >= 1 && title.length >= 1 && artist.length <= 60) {
      return { artist, title };
    }
  }

  return {
    artist: cleanedChannel || 'YouTube Music',
    title: stripped || rawTitle || 'Untitled Video',
  };
}

function isValidVideoId(videoId: string): boolean {
  return /^[a-zA-Z0-9_-]{6,20}$/.test(videoId);
}

function sanitizeAlbumName(raw: string | undefined | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === 'YouTube Music') return 'Single';
  if (/^[\s,.;:!?•·|/&+\-–—_]+$/.test(cleaned)) return 'Single';
  return cleaned;
}

function buildTrackItem(params: {
  videoId: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  year?: number;
  imageUrl?: string;
  formatLabel: string;
}): Track {
  const { videoId, title, artist, album, durationSec, year, imageUrl, formatLabel } = params;
  const resolvedImage =
    imageUrl || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

  return {
    id: `yt-${videoId}`,
    title: title.trim() || 'Untitled Track',
    artist: artist.trim() || 'Unknown Artist',
    album: sanitizeAlbumName(album),
    durationSec: durationSec > 0 ? Math.round(durationSec) : 180,
    ...(typeof year === 'number' && year >= 1950 && year <= 2035 ? { year } : {}),
    source: 'youtube',
    playable: true,
    youtubeVideoId: videoId,
    formatLabel,
    genre: '',
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: resolvedImage,
      palette: ['#180b12', '#D01840', '#F06078'],
      motif: deterministicMotif(videoId),
      monogram: (artist[0] || title[0] || 'Y').toUpperCase(),
    },
  };
}

export function buildInnertubeMusicSearchBody(query: string): string {
  return JSON.stringify({
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250101.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    query: query.trim().slice(0, 180),
    // Filter to Songs tab so official studio ATV tracks rank first
    params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ==',
  });
}

export function buildInnertubeWebSearchBody(query: string): string {
  return JSON.stringify({
    context: {
      client: {
        clientName: 'WEB',
        clientVersion: '2.20250101.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    query: query.trim().slice(0, 180),
  });
}

export function buildInnertubeNextBody(videoId: string): string {
  const cleanId = videoId.trim();
  return JSON.stringify({
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250101.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    videoId: cleanId,
    // RDAMVM<videoId> triggers YouTube Music's real listener-overlap Radio / Automix queue (~50 tracks)
    // instead of returning only the seed video itself.
    ...(isValidVideoId(cleanId) ? { playlistId: `RDAMVM${cleanId}` } : {}),
    enablePersistentPlaylistPanel: true,
    isAudioOnly: true,
    racyCheckOk: true,
    contentCheckOk: true,
  });
}

function getRunsText(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  const runs = (node as { runs?: Array<{ text?: unknown }> }).runs;
  if (!Array.isArray(runs)) return [];
  return runs
    .map((r) => (typeof r?.text === 'string' ? r.text : ''))
    .filter((s) => s.length > 0);
}

function getBestThumbUrl(thumbs: unknown): string | undefined {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return undefined;
  let bestUrl: string | undefined;
  let bestWidth = -1;
  for (const t of thumbs) {
    if (!t || typeof t !== 'object') continue;
    const item = t as { url?: unknown; width?: unknown };
    if (typeof item.url !== 'string' || !item.url.startsWith('https://')) continue;
    const width = typeof item.width === 'number' ? item.width : 0;
    if (width >= bestWidth) {
      bestWidth = width;
      bestUrl = item.url;
    }
  }
  return upgradeInnertubeThumbUrl(bestUrl);
}

function extractMusicItemVideoId(item: Record<string, unknown>): string {
  const overlay = item.overlay as
    | {
        musicItemThumbnailOverlayRenderer?: {
          content?: {
            musicPlayButtonRenderer?: {
              playNavigationEndpoint?: { watchEndpoint?: { videoId?: unknown } };
            };
          };
        };
      }
    | undefined;
  const fromOverlay =
    overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (typeof fromOverlay === 'string' && isValidVideoId(fromOverlay.trim())) {
    return fromOverlay.trim();
  }

  const playlistItemData = item.playlistItemData as { videoId?: unknown } | undefined;
  if (typeof playlistItemData?.videoId === 'string' && isValidVideoId(playlistItemData.videoId.trim())) {
    return playlistItemData.videoId.trim();
  }

  const flexCols = Array.isArray(item.flexColumns) ? item.flexColumns : [];
  for (const col of flexCols) {
    const runs = (
      col as {
        musicResponsiveListItemFlexColumnRenderer?: {
          text?: {
            runs?: Array<{ navigationEndpoint?: { watchEndpoint?: { videoId?: unknown } } }>;
          };
        };
      }
    )?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
    if (!Array.isArray(runs)) continue;
    for (const r of runs) {
      const vid = r?.navigationEndpoint?.watchEndpoint?.videoId;
      if (typeof vid === 'string' && isValidVideoId(vid.trim())) {
        return vid.trim();
      }
    }
  }
  return '';
}

function parseMusicMetadataParts(parts: string[]): {
  artist: string;
  album: string;
  durationSec: number;
  year?: number;
} {
  // Typical runs: ["Tame Impala", " • ", "Currents", " • ", "7:48"] or ["ElGrandeToto", " • ", "Caméléon", " • ", "2021"]
  const cleaned = parts
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[\s,.;:!?•·|/&+\-–—_]+$/.test(s));

  const leadingTypeSkipped =
    cleaned.length >= 2 && /^(?:song|video|single|ep|episode)$/i.test(cleaned[0])
      ? cleaned.slice(1)
      : cleaned;

  let durationSec = 0;
  let year: number | undefined;
  const nonDuration: string[] = [];
  for (const seg of leadingTypeSkipped) {
    const parsed = parseMmSsDuration(seg);
    if (parsed > 0 && durationSec === 0) {
      durationSec = parsed;
    } else if (/^(?:19|20)\d{2}$/.test(seg) && year === undefined && nonDuration.length >= 1) {
      year = Number(seg);
    } else if (!/^\d+(?:\.\d+)?[KMB]?\s*(?:plays|views)$/i.test(seg)) {
      nonDuration.push(seg);
    }
  }

  const artist = nonDuration[0] || '';
  const album = nonDuration[1] || '';
  return { artist, album, durationSec, year };
}

/**
 * Parses quota-free YouTube Music Innertube `search` responses into playable Vesper Track objects.
 */
export function parseInnertubeMusicSearchTracks(raw: unknown, limit = 12): Track[] {
  if (!raw || typeof raw !== 'object') return [];
  const data = raw as {
    contents?: {
      tabbedSearchResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Array<{
                  musicShelfRenderer?: {
                    contents?: Array<{ musicResponsiveListItemRenderer?: Record<string, unknown> }>;
                  };
                  musicCardShelfRenderer?: {
                    title?: unknown;
                    subtitle?: unknown;
                    thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } } };
                    onTap?: { watchEndpoint?: { videoId?: unknown } };
                  };
                }>;
              };
            };
          };
        }>;
      };
    };
  };

  const tabs = data.contents?.tabbedSearchResultsRenderer?.tabs;
  if (!Array.isArray(tabs)) return [];
  const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents;
  if (!Array.isArray(sections)) return [];

  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  for (const section of sections) {
    const card = section?.musicCardShelfRenderer;
    if (card) {
      const vid = card.onTap?.watchEndpoint?.videoId;
      const title = getRunsText(card.title).join('').trim();
      if (typeof vid === 'string' && isValidVideoId(vid) && title && !seenIds.has(vid)) {
        const meta = parseMusicMetadataParts(getRunsText(card.subtitle));
        if (meta.durationSec === 0 || (meta.durationSec >= 40 && meta.durationSec <= MAX_CURATED_TRACK_SEC)) {
          const candidate = buildTrackItem({
            videoId: vid,
            title,
            artist: meta.artist,
            album: meta.album,
            durationSec: meta.durationSec,
            year: meta.year,
            imageUrl: getBestThumbUrl(card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
            formatLabel: 'YouTube Music · Studio',
          });
          if (isCleanMusicTrack(candidate, { maxDurationSec: MAX_CURATED_TRACK_SEC })) {
            seenIds.add(vid);
            tracks.push(candidate);
            if (tracks.length >= limit) break;
          }
        }
      }
    }

    const items = section?.musicShelfRenderer?.contents;
    if (!Array.isArray(items)) continue;
    for (const entry of items) {
      const renderer = entry?.musicResponsiveListItemRenderer;
      if (!renderer) continue;

      const videoId = extractMusicItemVideoId(renderer);
      if (!videoId || seenIds.has(videoId)) continue;

      const flexCols = Array.isArray(renderer.flexColumns) ? renderer.flexColumns : [];
      const titleRuns = getRunsText(
        (flexCols[0] as { musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } })
          ?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const title = titleRuns.join('').trim();
      if (!title) continue;

      const metaRuns = getRunsText(
        (flexCols[1] as { musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } })
          ?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const fixedCols = Array.isArray(renderer.fixedColumns) ? renderer.fixedColumns : [];
      const fixedDurText = fixedCols
        .map((c) =>
          getRunsText(
            (c as { musicResponsiveListItemFixedColumnRenderer?: { text?: unknown } })
              ?.musicResponsiveListItemFixedColumnRenderer?.text
          ).join('')
        )
        .find((s) => parseMmSsDuration(s) > 0);

      const meta = parseMusicMetadataParts(metaRuns);
      const durationSec = meta.durationSec || parseMmSsDuration(fixedDurText);
      if (durationSec > 0 && (durationSec < 40 || durationSec > MAX_CURATED_TRACK_SEC)) continue;

      const thumbs = (
        renderer.thumbnail as {
          musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } };
        }
      )?.musicThumbnailRenderer?.thumbnail?.thumbnails;

      const candidate = buildTrackItem({
        videoId,
        title,
        artist: meta.artist,
        album: meta.album,
        durationSec,
        year: meta.year,
        imageUrl: getBestThumbUrl(thumbs),
        formatLabel: 'YouTube Music · Studio',
      });
      if (!isCleanMusicTrack(candidate, { maxDurationSec: MAX_CURATED_TRACK_SEC })) continue;

      seenIds.add(videoId);
      tracks.push(candidate);
      if (tracks.length >= limit) break;
    }
    if (tracks.length >= limit) break;
  }

  return tracks;
}

/**
 * Parses quota-free YouTube Web Innertube `search` responses (fallback for rare songs/OSTs).
 */
export function parseInnertubeWebSearchTracks(raw: unknown, limit = 10): Track[] {
  if (!raw || typeof raw !== 'object') return [];
  const data = raw as {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: Array<{
              itemSectionRenderer?: {
                contents?: Array<{
                  videoRenderer?: {
                    videoId?: unknown;
                    title?: unknown;
                    ownerText?: unknown;
                    longBylineText?: unknown;
                    lengthText?: { simpleText?: unknown };
                    thumbnail?: { thumbnails?: unknown };
                  };
                }>;
              };
            }>;
          };
        };
      };
    };
  };

  const sections =
    data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;
  if (!Array.isArray(sections)) return [];

  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  for (const section of sections) {
    const items = section?.itemSectionRenderer?.contents;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const vr = item?.videoRenderer;
      if (!vr) continue;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId.trim() : '';
      if (!videoId || !isValidVideoId(videoId) || seenIds.has(videoId)) continue;

      const rawTitle = getRunsText(vr.title).join('').trim();
      if (!rawTitle) continue;
      const durationSec = parseMmSsDuration(
        typeof vr.lengthText?.simpleText === 'string' ? vr.lengthText.simpleText : undefined
      );
      if (durationSec > 0 && durationSec < 40) continue;
      // Reject long mixes/compilations/DJ sets (> 9 min)
      if (durationSec > MAX_CURATED_TRACK_SEC) continue;

      const owner =
        getRunsText(vr.ownerText).join('').trim() ||
        getRunsText(vr.longBylineText).join('').trim();
      const { artist, title } = cleanVideoTitleAndArtist(rawTitle, owner);

      const candidate = buildTrackItem({
        videoId,
        title,
        artist,
        album: 'Single',
        durationSec,
        imageUrl: getBestThumbUrl(vr.thumbnail?.thumbnails),
        formatLabel: 'YouTube · Full',
      });
      if (!isCleanMusicTrack(candidate, { maxDurationSec: MAX_CURATED_TRACK_SEC })) continue;

      seenIds.add(videoId);
      tracks.push(candidate);
      if (tracks.length >= limit) break;
    }
    if (tracks.length >= limit) break;
  }

  return tracks;
}

/**
 * Parses quota-free YouTube Music `next` automix responses into similar tracks.
 */
export function parseInnertubeNextTracks(
  raw: unknown,
  limit = 12,
  excludeVideoId?: string
): Track[] {
  if (!raw || typeof raw !== 'object') return [];
  const data = raw as {
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: Array<{
              tabRenderer?: {
                content?: {
                  musicQueueRenderer?: {
                    content?: {
                      playlistPanelRenderer?: {
                        contents?: Array<{
                          playlistPanelVideoRenderer?: {
                            videoId?: unknown;
                            title?: unknown;
                            longBylineText?: unknown;
                            shortBylineText?: unknown;
                            lengthText?: unknown;
                            thumbnail?: { thumbnails?: unknown };
                          };
                        }>;
                      };
                    };
                  };
                };
              };
            }>;
          };
        };
      };
    };
  };

  const tabs =
    data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs;
  if (!Array.isArray(tabs)) return [];

  const contents =
    tabs[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents;
  if (!Array.isArray(contents)) return [];

  const tracks: Track[] = [];
  const seenIds = new Set<string>();
  if (excludeVideoId) seenIds.add(excludeVideoId.trim());

  for (const entry of contents) {
    const pv = entry?.playlistPanelVideoRenderer;
    if (!pv) continue;
    const videoId = typeof pv.videoId === 'string' ? pv.videoId.trim() : '';
    if (!videoId || !isValidVideoId(videoId) || seenIds.has(videoId)) continue;

    const title = getRunsText(pv.title).join('').trim();
    if (!title) continue;
    const meta = parseMusicMetadataParts(
      getRunsText(pv.longBylineText || pv.shortBylineText)
    );
    const lengthRuns = getRunsText(pv.lengthText).join('');
    const durationSec = parseMmSsDuration(lengthRuns) || meta.durationSec;
    if (durationSec > 0 && (durationSec < 40 || durationSec > MAX_CURATED_TRACK_SEC)) continue;

    const candidate = buildTrackItem({
      videoId,
      title,
      artist: meta.artist,
      album: meta.album,
      durationSec,
      year: meta.year,
      imageUrl: getBestThumbUrl(pv.thumbnail?.thumbnails),
      formatLabel: 'YouTube Music · Radio',
    });
    if (!isCleanMusicTrack(candidate, { maxDurationSec: MAX_CURATED_TRACK_SEC })) continue;

    seenIds.add(videoId);
    tracks.push(candidate);
    if (tracks.length >= limit) break;
  }

  return tracks;
}
