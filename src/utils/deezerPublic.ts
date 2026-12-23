import type { ArtworkVariant, Track } from '../types/music';
import { matchesArtistName } from './artistMatch';
import { normalizeText } from './formatters';

export interface DeezerArtistCandidate {
  id?: number;
  name?: string;
  picture_xl?: string;
  picture_big?: string;
  picture_medium?: string;
  nb_fan?: number;
}

export interface DeezerTrackCandidate {
  id?: number;
  title?: string;
  title_short?: string;
  duration?: number;
  preview?: string;
  rank?: number;
  artist?: { id?: number; name?: string };
  album?: {
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    cover_medium?: string;
  };
}

export interface DeezerRelatedArtistResult {
  id: number;
  name: string;
  pictureUrl?: string;
}

const MOTIFS: ArtworkVariant['motif'][] = ['waves', 'prism', 'rings', 'horizon', 'grid', 'bars'];

function deterministicMotif(seed: string): ArtworkVariant['motif'] {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

function validDeezerArtistPic(raw: DeezerArtistCandidate): string | undefined {
  const pic = raw.picture_xl || raw.picture_big || raw.picture_medium || '';
  if (
    pic &&
    /^https:\/\//i.test(pic) &&
    !/\/artist\/\/|\/artist\/d41d8cd98f00b204e9800998ecf8427e/i.test(pic)
  ) {
    return pic;
  }
  return undefined;
}

function validHttpsUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  return /^https:\/\//i.test(raw) ? raw : undefined;
}

/**
 * Resolves the best Deezer artist ID for a seed artist, preferring an artist verified
 * to have released `trackTitle` when provided so homonyms (e.g. Moroccan rapper "Stormy")
 * never resolve to an unrelated artist sharing the same name.
 */
export function pickBestDeezerArtistId(
  artistName: string,
  trackTitle: string | undefined,
  artistCandidates: DeezerArtistCandidate[],
  trackCandidates: DeezerTrackCandidate[] = []
): number | null {
  const cleanArtist = artistName.trim();
  const cleanTitle = (trackTitle || '').trim();
  const titleNorm = normalizeText(cleanTitle);

  if (cleanArtist && titleNorm && trackCandidates.length > 0) {
    const verified = trackCandidates
      .filter((t) => {
        if (!t?.artist?.id || !t.artist.name) return false;
        if (!matchesArtistName(t.artist.name, cleanArtist)) return false;
        const tNorm = normalizeText(t.title_short || t.title || '');
        if (!tNorm) return false;
        return tNorm === titleNorm || tNorm.includes(titleNorm) || titleNorm.includes(tNorm);
      })
      .sort((a, b) => (b.rank || 0) - (a.rank || 0));

    if (verified[0]?.artist?.id) {
      return Number(verified[0].artist.id);
    }
  }

  const exactMatches = artistCandidates.filter(
    (c) => Boolean(c?.id && c?.name) && matchesArtistName(String(c.name), cleanArtist)
  );
  exactMatches.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0));
  const best = exactMatches[0] ?? artistCandidates.find((c) => Boolean(c?.id));
  return best?.id ? Number(best.id) : null;
}

/**
 * Parses Deezer `/artist/{id}/related` results into clean peer artist entries,
 * excluding the seed artist itself and invalid placeholder images.
 */
export function parseDeezerRelatedArtists(
  rawList: DeezerArtistCandidate[],
  seedArtist: string,
  limit = 8
): DeezerRelatedArtistResult[] {
  const out: DeezerRelatedArtistResult[] = [];
  const seen = new Set<string>();
  const cleanSeed = seedArtist.trim();

  for (const r of rawList) {
    if (!r?.id || !r?.name) continue;
    const name = String(r.name).trim();
    if (!name || (cleanSeed && matchesArtistName(name, cleanSeed))) continue;
    const key = normalizeText(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: Number(r.id),
      name,
      pictureUrl: validDeezerArtistPic(r),
    });
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Maps a raw Deezer public API track (from `/artist/{id}/radio` or `/artist/{id}/top`)
 * into a Vesper Track metadata object matching `server.ts`.
 */
export function mapDeezerApiTrack(raw: DeezerTrackCandidate): Track | null {
  if (!raw?.id || !raw.title || !raw.artist?.name) return null;
  const previewUrl = validHttpsUrl(raw.preview);
  if (!previewUrl) return null;
  const imageUrl = validHttpsUrl(raw.album?.cover_xl || raw.album?.cover_big || raw.album?.cover_medium);
  const fullDurationSec =
    typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration > 0
      ? Math.round(raw.duration)
      : 180;
  const artist = raw.artist.name.trim();
  const title = raw.title.trim();

  return {
    id: `dzr-${raw.id}`,
    title,
    artist,
    album: raw.album?.title?.trim() || 'Single',
    durationSec: 30,
    fullDurationSec,
    source: 'deezer',
    playable: true,
    isPreview: true,
    streamUrl: previewUrl,
    formatLabel: 'Deezer · 30s Preview',
    genre: '',
    plays: typeof raw.rank === 'number' && Number.isFinite(raw.rank) ? raw.rank : 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      ...(imageUrl ? { imageUrl } : {}),
      palette: ['#180b12', '#D01840', '#F06078'],
      motif: deterministicMotif(String(raw.id)),
      monogram: (artist[0] || title[0] || 'D').toUpperCase(),
    },
  };
}

/**
 * Interleaves Deezer artist-radio, related-artist top songs, and seed artist songs
 * into a balanced, deduplicated candidate pool.
 */
export function interleaveDeezerRelatedTracks(
  seedTracks: Track[],
  radioTracks: Track[],
  relatedTrackLists: Track[][],
  maxCount = 16
): Track[] {
  const merged: Track[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (item: Track | undefined) => {
    if (!item || !item.id || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    merged.push(item);
  };

  for (let round = 0; round < 6; round += 1) {
    pushUnique(radioTracks[round]);
    for (const list of relatedTrackLists) {
      pushUnique(list[round]);
    }
    if (round < 2) pushUnique(seedTracks[round]);
    if (merged.length >= maxCount) break;
  }

  for (let i = 6; i < radioTracks.length && merged.length < maxCount; i += 1) {
    pushUnique(radioTracks[i]);
  }

  return merged.slice(0, maxCount);
}
