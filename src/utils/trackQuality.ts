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
  /\b(?:suno(?:\s+ai)?|udio(?:\s+ai)?|boomy|riffusion|musiclm|musicgen|mubert|aiva|loudly\s+ai|soundraw|ecrett|beatoven|songr|kits\s+ai|stable\s+audio|ace[\s-]+step|diffrythm|elevenlabs|lyria|chatgpt|altered\s+or\s+synthetic|synthetic\s+(?:content|vocal(?:s|ist)?|music|artist|band)|ai[\s-]+generated|ai[\s-]+music|ai[\s-]+song|ai[\s-]+cover|ai[\s-]+voice|ai[\s-]+vocal(?:s|ist)?|ai[\s-]+remix|ai[\s-]+version|ai[\s-]+track|ai[\s-]+beat(?:s)?|ai[\s-]+persona|ai[\s-]+band|ai[\s-]+artist|ai[\s-]+singer|ai[\s-]+(?:country|phonk|soul|blues|rap|hip[\s-]*hop|lofi|lo[\s-]*fi|jazz|rock|metal|synthwave|pop|r&b)|made\s+with\s+ai|created\s+with\s+ai|generated\s+(?:by|with)\s+(?:ai|suno|udio|riffusion|musicgen|boomy|mubert)|100%\s+ai|vocal\s+clone|rvc\s+cover)\b/i;

/**
 * Disclosure phrases found inside video descriptions/subtitles when channels confess or label synthetic audio.
 */
const AI_DISCLOSURE_RE =
  /\b(?:made\s+with\s+(?:suno|udio|riffusion|boomy|mubert|aiva|soundraw|ai)|generated\s+(?:with|by)\s+(?:suno|udio|riffusion|musicgen|stable\s+audio|ai)|created\s+(?:with|by|using)\s+(?:suno|udio|riffusion|musicgen|ai)|ai[\s-]+generated\s+(?:music|song|track|audio|vocals?|album)|altered\s+or\s+synthetic\s+content|100%\s+ai[\s-]*generated|written\s+and\s+generated\s+(?:with|by)\s+ai|suno\.com|udio\.com)\b/i;

/**
 * Documented, widely confirmed AI-only synthetic bands/acts (zero false positives on real human artists).
 */
const CONFIRMED_AI_ARTISTS = new Set([
  'the velvet sundown',
  'velvet sundown',
  'aventhis',
  'breaking rust',
  'xania monet',
  'enlly blue',
]);

/**
 * Promo/spam/royalty-free/background-noise SEO phrasing typical of content farms and AI slop uploads.
 */
const SPAM_SLOP_TITLE_RE =
  /\b(?:free\s+audius\s+exclusive|free\s+download|no\s+copyright(?:\s+music|\s+sounds?)?|copyright\s+free|royalty[\s-]+free|dmca\s+free|ncs\s+release|free\s+to\s+use|background\s+music\s+for|music\s+for\s+(?:sleeping|studying|reading|working|relaxing|relaxation|focus|meditation|yoga|driving|gaming)|healing\s+frequenc(?:y|ies)|(?:396|417|432|528|639|741|852|963)\s*hz|binaural\s+beats?|solfeggio|isochronic\s+tones?|rain\s+sounds?|white\s+noise|brown\s+noise|pink\s+noise|ocean\s+waves?\s+sounds?|fireplace\s+sounds?|meditation\s+music|yoga\s+music|spa\s+music|sleep\s+music|study\s+music|calm\s+music|relaxing\s+(?:piano|music|jazz|guitar|sounds?)|soft\s+jazz\s+for|coffee\s+shop\s+jazz|cozy\s+jazz|rainy\s+day\s+jazz|christmas\s+carol|lullaby\s+for|asmr|cortisol\s+level|brainrot|skibidi|sigma\s+(?:edit|phonk)|gigachad|aura\s+farming|aggressive\s+drift\s+phonk|gym\s+phonk|phonk\s+edit|ultra\s+slowed|super\s+slowed|slowed\s*(?:\+|&|and)\s*reverb|brazilian\s+funk\s+slowed|8d\s+audio|(?:1|2|3|4|5|8|10)\s*hours?|tiktok\s+(?:mashup|edit)|tik\s+tok\s+(?:mashup|edit))\b/i;

/**
 * Speed/pitch edit variants commonly mass-farmed on YouTube Music (slowed, sped up, nightcore, bass boosted).
 * These remain playable when explicitly searched, but should be excluded from Radio/Autoplay & algorithmic mixes
 * and demoted in ranking unless the user intentionally plays an edit.
 */
const SLOP_EDIT_VARIANT_RE =
  /[\(\[\-–—]\s*(?:ultra\s+slowed|super\s+slowed|slowed(?:\s*(?:\+|&|and|down)\s*reverb|\s+down|\s+version)?|sped\s*up(?:\s*(?:\+|&|and)\s*reverb)?|speed\s*up|nightcore|bass\s*boosted|8d\s*audio|reverb(?:\s+version)?|looped|tik\s*tok\s*(?:version|edit))\b/i;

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
  'lofi vault',
  'chill vibes',
  'chill music',
  'chill vault',
  'relaxing music',
  'sleep music',
  'sleep vault',
  'study music',
  'ambient music',
  'ambient vault',
  'aura vault',
  'aura phonk',
  'phonk hub',
  'phonk killer',
  'slowed station',
  'nightcore realm',
  'galactic reverb',
  'reverb vault',
  'global sound ai',
  'cozy jazz',
  'midnight jazz',
  'rainy day jazz',
  'focus flow',
  'deep focus',
  'gaelic whispers',
  'celtic whispers',
  'healing sounds',
  'nature sounds',
  'true chad',
  'beat store',
  'type beats',
  'free beats',
  'sound lab',
  'music lab',
  'beats lab',
  'studio ai',
  'ai beats',
  'ai records',
]);

const SLOP_ARTIST_RE =
  /\b(?:suno\s*ai|udio\s*ai|ai\s+(?:music|generated|beats?|records?|phonk|studio|sound|radio|songs?|artists?)|no\s*copyright\s*sounds?|royalty\s*free|free\s+beats?|type\s+beats?|relaxing\s+music|healing\s+(?:sounds?|frequency|music)|sleep\s+(?:music|sounds?|vault)|study\s+(?:music|beats?)|meditation\s+music|nature\s+sounds?|white\s+noise|rain\s+sounds?|deep\s+house\s+chill|lofi\s+(?:beats?|girl|study|chill|vault)|lo-fi\s+(?:beats?|vault|study|chill)|chill\s+(?:vibes?|beats?|out|music|vault)|(?:aura|reverb|ambient)\s+vault|(?:slowed|reverb)\s+(?:station|hub|realm|central|channel)|nightcore\s+(?:realm|station|hub|central)|phonk\s+(?:hub|vault|killer|station|ai)|brainwave(?:s)?\s+(?:music|beats?|sounds?)?|(?:gaelic|celtic|mystic|angelic|serenity)\s+whispers?|auto[\s-]*generated|-\s*topic$)\b/i;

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

const AI_COPYCAT_SUFFIX_RE = /^(?:band|music|official|project|records|ai|tribute|sessions|radio)$/;

export function isConfirmedAiArtist(rawArtist?: string | null): boolean {
  if (!rawArtist || typeof rawArtist !== 'string') return false;
  const cleaned = formatDisplayArtist(rawArtist).trim();
  if (!cleaned) return false;
  const matchesConfirmed = (candidate: string): boolean => {
    const norm = normalizeText(candidate);
    if (!norm) return false;
    if (CONFIRMED_AI_ARTISTS.has(norm)) return true;
    // Catch copycat/imposter suffixes like "The Velvet Sundown Band" or "Aventhis Official"
    const words = norm.split(' ');
    if (words.length >= 2 && AI_COPYCAT_SUFFIX_RE.test(words[words.length - 1])) {
      const base = words.slice(0, -1).join(' ');
      if (CONFIRMED_AI_ARTISTS.has(base)) return true;
    }
    return false;
  };
  if (matchesConfirmed(cleaned)) return true;
  // Also catch collab credits containing a confirmed synthetic act
  const parts = cleaned.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i);
  for (const part of parts) {
    if (matchesConfirmed(part)) return true;
  }
  return false;
}

export function hasAiDisclosureText(text?: string | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return AI_DISCLOSURE_RE.test(text);
}

export function isSlopEditVariant(title?: string | null): boolean {
  if (!title || typeof title !== 'string') return false;
  return SLOP_EDIT_VARIANT_RE.test(title) || /\b(?:ultra|super)\s+slowed\b/i.test(title);
}

export function isSlopArtistName(rawArtist?: string | null): boolean {
  if (!rawArtist || typeof rawArtist !== 'string') return true;
  const trimmed = rawArtist.trim();
  if (!trimmed) return true;
  if (isConfirmedAiArtist(trimmed)) return true;
  const norm = normalizeText(formatDisplayArtist(trimmed));
  if (!norm) return true;
  if (SLOP_ARTIST_EXACT.has(norm)) return true;
  if (SLOP_ARTIST_RE.test(trimmed)) return true;
  if (AI_SLOP_TEXT_RE.test(trimmed)) return true;
  return false;
}

/**
 * Detects likely AI-generated slop, confirmed synthetic acts, SEO keyword-stuffed uploads,
 * promo/free-download spam, ambient noise farms, meme mashups, and broken/unclosed mashup titles.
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
  if (subtitle && hasAiDisclosureText(subtitle.slice(0, 600))) {
    return true;
  }

  // SEO spam / royalty-free / sleep-noise / edit-farm / meme mashup phrasing
  if (SPAM_SLOP_TITLE_RE.test(combined)) return true;

  // Pipe-separated SEO titles ("Song 🎄 | Beautiful Celtic Carol | Channel Name")
  const pipeCount = (title.match(/\|/g) || []).length;
  if (pipeCount >= 2) return true;
  const emojis = title.match(EMOJI_CHAR_RE) || [];
  if (emojis.length >= 1 && pipeCount >= 1) return true;
  if (emojis.length >= 3) return true;

  // Broken truncated mashup titles like "Titanium x Please Me ("
  if (/\([^)]*$/.test(title) && /\s+x\s+/i.test(title)) return true;

  // Known AI/confirmed-synthetic/distributor/mood-farm/generic uploaders
  if (isSlopArtistName(artist)) return true;

  // All-caps promo tags inside brackets/parens
  if (/[\(\[]\s*(?:free\s+exclusive|free\s+dl|no\s+copyright|royalty\s+free|out\s+now|prod\.?\s+by\s+ai|ai\s+generated)\s*[\)\]]/i.test(title)) {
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

  if (isSlopEditVariant(track.title)) {
    score -= 18;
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
