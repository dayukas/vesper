import type { Track } from '../types/music';
import { formatDisplayArtist, normalizeText } from './formatters';
import {
  isJunkHomeTrack,
  isOverlongForVibe,
  isVideoThumbnailUrl,
  MAX_CURATED_TRACK_SEC,
} from './officialArtwork';

/**
 * Explicit AI music generator names, prompt/persona markers, and synthetic-slop tags.
 * Uses strict word boundaries and compound phrases so legitimate songs (e.g. "Rain", "AI", "Christmas")
 * are never falsely flagged.
 */
const AI_SLOP_TEXT_RE =
  /\b(?:suno(?:\s+ai)?|udio(?:\s+ai)?|boomy|riffusion|musiclm|mubert|aiva|loudly\s+ai|soundraw|ecrett|beatoven|chatgpt|ai[\s-]+generated|ai[\s-]+music|ai[\s-]+song|ai[\s-]+cover|ai[\s-]+voice|ai[\s-]+vocal|ai[\s-]+remix|ai[\s-]+version|ai[\s-]+track|ai[\s-]+beat|ai[\s-]+persona|made\s+with\s+ai|created\s+with\s+ai|generated\s+by\s+ai|100%\s+ai|vocal\s+clone|rvc\s+cover)\b/i;

/**
 * Promo/spam/royalty-free/background-noise SEO phrasing typical of content farms and AI slop uploads.
 */
const SPAM_SLOP_TITLE_RE =
  /\b(?:free\s+audius\s+exclusive|free\s+download|no\s+copyright(?:\s+music|\s+sounds?)?|copyright\s+free|royalty[\s-]+free|dmca\s+free|ncs\s+release|free\s+to\s+use|background\s+music\s+for|music\s+for\s+(?:sleeping|studying|reading|working|relaxing|relaxation|focus|meditation|yoga|driving|gaming)|healing\s+frequenc(?:y|ies)|(?:396|417|432|528|639|741|852|963)\s*hz|binaural\s+beats?|solfeggio|isochronic\s+tones?|rain\s+sounds?|white\s+noise|brown\s+noise|pink\s+noise|ocean\s+waves?\s+sounds?|fireplace\s+sounds?|meditation\s+music|yoga\s+music|spa\s+music|sleep\s+music|study\s+music|calm\s+music|relaxing\s+(?:piano|music|jazz|guitar|sounds?)|soft\s+jazz\s+for|coffee\s+shop\s+jazz|christmas\s+carol|lullaby\s+for|asmr|cortisol\s+level|brainrot|skibidi|sigma\s+edit|gigachad|tiktok\s+mashup|tik\s+tok\s+mashup)\b/i;

/**
 * Emoji clutter typical of auto-generated YouTube SEO slop titles
 * (e.g. "O Holy Night 🎄 | Beautiful Irish Celtic Christmas Carol | Gaelic Whispers").
 */
const EMOJI_CHAR_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

/**
 * Generic/auto-generated distributor channels, mood-farm personas, and non-artist uploaders.
 */
const SLOP_ARTIST_EXACT = new Set([
  'release',
  'auto generated',
  'auto-generated',
  'various',
  'various artists',
  'unknown',
  'unknown artist',
  'independent artist',
  'youtube music',
  'youtube',
  'spotify',
  'deezer',
  'audius',
  'audius artist',
  'jamendo',
  'soundcloud',
  'ncs',
  'no copyright sounds',
  'nocopyrightsounds',
  'ai music',
  'suno',
  'suno ai',
  'udio',
  'udio ai',
  'music bot',
  'deep house chill',
  'lofi girl',
  'lofi beats',
  'chill vibes',
  'chill music',
  'relaxing music',
  'sleep music',
  'study music',
  'ambient music',
  'gaelic whispers',
  'celtic whispers',
  'healing sounds',
  'nature sounds',
  'true chad',
  'beat store',
  'type beats',
  'free beats',
]);

const SLOP_ARTIST_RE =
  /\b(?:suno\s*ai|udio\s*ai|ai\s+music|ai\s+generated|no\s*copyright\s*sounds?|royalty\s*free|free\s+beats?|type\s+beats?|relaxing\s+music|healing\s+(?:sounds?|frequency|music)|sleep\s+music|study\s+(?:music|beats?)|meditation\s+music|nature\s+sounds?|white\s+noise|rain\s+sounds?|deep\s+house\s+chill|lofi\s+(?:beats?|girl|study|chill)|chill\s+(?:vibes?|beats?|out|music)|(?:gaelic|celtic|mystic|angelic|serenity)\s+whispers?|auto[\s-]*generated|-\s*topic$)\b/i;

/**
 * Sources that frequently host unvetted bedroom uploads, AI spam, or spoken-word/live dumps.
 * They remain playable when a user explicitly searches/saves them, but should not pollute
 * algorithmic vibes, taste profiles, Daily Mixes, or Recommended Stations unless heavily vetted.
 */
const UNVETTED_OPEN_SOURCES = new Set<Track['source']>([
  'jamendo',
  'archive',
  'openverse',
  'ccmixter',
  'hearthis',
  'fma',
]);

export function isSlopArtistName(rawArtist?: string | null): boolean {
  if (!rawArtist || typeof rawArtist !== 'string') return true;
  const trimmed = rawArtist.trim();
  if (!trimmed || trimmed.length < 2) return true;
  const norm = normalizeText(formatDisplayArtist(trimmed));
  if (!norm || norm.length < 2) return true;
  if (SLOP_ARTIST_EXACT.has(norm)) return true;
  if (SLOP_ARTIST_RE.test(trimmed)) return true;
  if (AI_SLOP_TEXT_RE.test(trimmed)) return true;
  return false;
}

/**
 * Detects likely AI-generated slop, SEO keyword-stuffed uploads, promo/free-download spam,
 * ambient noise farms, meme mashups, and broken/unclosed mashup titles.
 */
export function isLikelyAiOrSlopTrack(track: Partial<Track> | null | undefined): boolean {
  if (!track) return true;
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  const subtitle = (track.subtitle || '').trim();
  const tagsText = Array.isArray(track.tags) ? track.tags.join(' ') : '';
  const combined = `${title} ${artist} ${album}`;

  if (!title) return true;

  // Explicit AI generation tags across title, artist, album, tags, or short description
  if (AI_SLOP_TEXT_RE.test(combined) || AI_SLOP_TEXT_RE.test(tagsText)) return true;
  if (subtitle && subtitle.length <= 280 && /\b(?:made\s+with\s+suno|generated\s+with\s+(?:suno|udio|ai)|created\s+with\s+(?:suno|udio|ai)|ai[\s-]+generated\s+(?:music|song|track))\b/i.test(subtitle)) {
    return true;
  }

  // SEO spam / royalty-free / sleep-noise / meme mashup phrasing
  if (SPAM_SLOP_TITLE_RE.test(combined)) return true;

  // Pipe-separated SEO titles ("Song 🎄 | Beautiful Celtic Carol | Channel Name")
  const pipeCount = (title.match(/\|/g) || []).length;
  if (pipeCount >= 2) return true;
  const emojis = title.match(EMOJI_CHAR_RE) || [];
  if (emojis.length >= 1 && pipeCount >= 1) return true;
  if (emojis.length >= 3) return true;

  // Broken truncated mashup titles like "Titanium x Please Me ("
  if (/\([^)]*$/.test(title) && /\s+x\s+/i.test(title)) return true;

  // Known AI/distributor/mood-farm/generic uploaders
  if (isSlopArtistName(artist)) return true;

  // All-caps promo tags inside brackets/parens
  if (/[\(\[]\s*(?:free\s+exclusive|free\s+dl|no\s+copyright|royalty\s+free|out\s+now|prod\.?\s+by\s+ai)\s*[\)\]]/i.test(title)) {
    return true;
  }

  return false;
}

/**
 * Returns true if a track comes from an unvetted open source or is a low-engagement
 * Audius upload that shouldn't be mixed into algorithmic vibes/recommendations by default.
 */
export function isLowTrustAlgorithmicTrack(
  track: Partial<Track> | null | undefined,
  options?: { minAudiusPlays?: number; allowOpenSources?: boolean }
): boolean {
  if (!track) return true;
  const source = track.source;
  if (source && !options?.allowOpenSources && UNVETTED_OPEN_SOURCES.has(source)) {
    return true;
  }
  if (source === 'audius') {
    const minPlays = options?.minAudiusPlays ?? 500;
    const plays = typeof track.plays === 'number' && Number.isFinite(track.plays) ? track.plays : 0;
    if (plays < minPlays) return true;
  }
  return false;
}

/**
 * Unified quality gate for recommendations, Daily Mixes, Stations, Top Mixes,
 * Suggestions, and taste learning.
 */
export function isCleanMusicTrack(
  track: Track | null | undefined,
  options?: {
    maxDurationSec?: number;
    allowOpenSources?: boolean;
    minAudiusPlays?: number;
    strictSourceTrust?: boolean;
  }
): boolean {
  if (!track || !track.playable || track.source === 'radio' || track.isLive) return false;
  const maxSec = options?.maxDurationSec ?? MAX_CURATED_TRACK_SEC;
  if (isOverlongForVibe(track, maxSec)) return false;
  if (isJunkHomeTrack(track)) return false;
  if (isLikelyAiOrSlopTrack(track)) return false;
  if (
    options?.strictSourceTrust &&
    isLowTrustAlgorithmicTrack(track, {
      minAudiusPlays: options.minAudiusPlays,
      allowOpenSources: options.allowOpenSources,
    })
  ) {
    return false;
  }
  return true;
}

/**
 * Calibrated source/metadata quality score used by taste ranking and vibe scoring
 * so verified official releases naturally outrank unverified uploads without overriding vibe match.
 */
export function getTrackQualityScore(track: Track): number {
  let score = 0;
  const label = track.formatLabel || '';
  const plays = typeof track.plays === 'number' && Number.isFinite(track.plays) ? track.plays : 0;

  if (track.source === 'youtube') {
    if (/studio/i.test(label)) score += 12;
    else if (/radio/i.test(label)) score += 10;
    else score += 6;
  } else if (track.source === 'local' || track.source === 'imported') {
    score += 10;
  } else if (track.source === 'deezer' || track.source === 'preview') {
    score += 8;
  } else if (track.source === 'audius') {
    if (plays >= 25_000) score += 6;
    else if (plays >= 5_000) score += 2;
    else if (plays >= 1_000) score -= 2;
    else if (plays >= 200) score -= 10;
    else score -= 24;
  } else if (UNVETTED_OPEN_SOURCES.has(track.source)) {
    score -= 20;
  }

  if (track.artwork?.imageUrl) {
    score += isVideoThumbnailUrl(track.artwork.imageUrl) ? 1 : 4;
  } else {
    score -= 3;
  }

  if (plays > 0) {
    score += Math.min(6, Math.log10(plays + 1) * 1.4);
  }

  if (isLikelyAiOrSlopTrack(track)) {
    score -= 80;
  }

  return score;
}

/**
 * Filters a candidate list down to clean, non-AI, non-spam music tracks.
 * If `strictSourceTrust` drops everything and `fallbackToNonSlop` is true (default),
 * retries without source restriction while STILL never letting AI/slop/overlong junk through.
 */
export function filterOutSlopAndJunk(
  tracks: Track[],
  options?: {
    maxDurationSec?: number;
    minAudiusPlays?: number;
    strictSourceTrust?: boolean;
    fallbackToNonSlop?: boolean;
  }
): Track[] {
  const strict = tracks.filter((t) =>
    isCleanMusicTrack(t, {
      maxDurationSec: options?.maxDurationSec,
      minAudiusPlays: options?.minAudiusPlays,
      strictSourceTrust: options?.strictSourceTrust,
    })
  );
  if (strict.length > 0 || !options?.strictSourceTrust || options.fallbackToNonSlop === false) {
    return strict;
  }
  return tracks.filter((t) =>
    isCleanMusicTrack(t, {
      maxDurationSec: options?.maxDurationSec,
      strictSourceTrust: false,
    })
  );
}
