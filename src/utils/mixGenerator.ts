import type { ArtworkVariant, Track } from '../types/music';
import { formatDisplayArtist, normalizeText } from './formatters';
import {
  getCoreTrackKey,
  hasRealUserMusic,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isVideoThumbnailUrl,
} from './officialArtwork';
import { scoreTrackForTaste, type TasteProfile } from './taste';

export type MoodId = 'all' | 'focus' | 'late-night' | 'energy' | 'chill';

export interface DailyMix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  artwork: ArtworkVariant;
  collageUrls?: string[];
  accentLabel: string;
}

export const MOOD_TABS: Array<{ id: MoodId; label: string }> = [
  { id: 'all', label: 'All Vibes' },
  { id: 'focus', label: 'Focus' },
  { id: 'late-night', label: 'Late Night' },
  { id: 'energy', label: 'High Energy' },
  { id: 'chill', label: 'Chill' },
];

function prioritizeRealStreams(tracks: Track[]): Track[] {
  const youtubeFull = tracks.filter((t) => t.source === 'youtube' && Boolean(t.youtubeVideoId) && !t.isPreview);
  const realFull = tracks.filter((t) => t.source !== 'youtube' && Boolean(t.streamUrl || t.blobUrl) && !t.isPreview);
  const realPreview = tracks.filter((t) => Boolean(t.streamUrl) && t.isPreview);
  const mockOnly = tracks.filter((t) => t.source !== 'youtube' && !t.streamUrl && !t.blobUrl);
  return [...youtubeFull, ...realFull, ...realPreview, ...mockOnly];
}

export function filterTracksByMood(tracks: Track[], mood: MoodId): Track[] {
  const playable = prioritizeRealStreams(tracks.filter((t) => t.playable && t.source !== 'radio'));
  if (mood === 'all') return playable;

  return playable.filter((t) => {
    const genre = normalizeText(`${t.genre} ${t.album} ${t.title}`);
    const energy = t.energy ?? 0.5;
    switch (mood) {
      case 'focus':
        return (
          energy <= 0.52 ||
          genre.includes('ambient') ||
          genre.includes('lofi') ||
          genre.includes('instrumental') ||
          genre.includes('classical') ||
          genre.includes('minimal')
        );
      case 'late-night':
        return (
          (energy >= 0.3 && energy <= 0.68) ||
          genre.includes('synth') ||
          genre.includes('dub') ||
          genre.includes('noir') ||
          genre.includes('night') ||
          genre.includes('trip') ||
          genre.includes('r b')
        );
      case 'energy':
        return (
          energy >= 0.66 ||
          genre.includes('electronic') ||
          genre.includes('house') ||
          genre.includes('techno') ||
          genre.includes('garage') ||
          genre.includes('dance') ||
          genre.includes('hip hop')
        );
      case 'chill':
        return (
          energy <= 0.55 ||
          genre.includes('jazz') ||
          genre.includes('downtempo') ||
          genre.includes('soul') ||
          genre.includes('acoustic') ||
          genre.includes('ambient')
        );
    }
  });
}

/**
 * Generates up to 4 personalized Daily Mixes dynamically from the user's real listening
 * taste (top artists, genres, likes, play counts), full streams, and library tracks.
 */
export function buildDailyMixes(
  tracks: Track[],
  likedTrackIds: Set<string>,
  tasteProfile?: TasteProfile,
  recentIds: string[] = [],
  playCounts: Record<string, number> = {}
): DailyMix[] {
  const useRealOnly = hasRealUserMusic(tracks, likedTrackIds, recentIds);
  const rawPlayable = prioritizeRealStreams(
    tracks.filter(
      (t) =>
        t.playable &&
        t.source !== 'radio' &&
        !isJunkHomeTrack(t) &&
        (!useRealOnly || !isDemoSeedTrack(t))
    )
  );
  const basePlayable = rawPlayable.length > 0
    ? rawPlayable
    : prioritizeRealStreams(tracks.filter((t) => t.playable && t.source !== 'radio'));
  if (basePlayable.length === 0) return [];

  // Re-order the base pool around user taste when we have real listening signals
  const playable = tasteProfile?.hasSignal
    ? [...basePlayable].sort(
        (a, b) =>
          scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
          scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
      )
    : basePlayable;

  const liveAudius = playable.filter((t) => t.source === 'audius' && t.id.startsWith('aud-live-'));
  const allAudius = liveAudius.length > 0 ? liveAudius : playable.filter((t) => t.source === 'audius');
  const chartPreviews = playable.filter((t) => t.source === 'preview');
  const liked = playable.filter((t) => likedTrackIds.has(t.id));
  const lateNight = filterTracksByMood(playable, 'late-night');
  const energy = filterTracksByMood(playable, 'energy');
  const topArtist = tasteProfile?.topArtists[0];
  const topGenre = tasteProfile?.topGenres[0];

  const pickUnique = (primary: Track[], fallback: Track[], max = 12): Track[] => {
    const seenIds = new Set<string>();
    const seenCores = new Set<string>();
    const out: Track[] = [];
    for (const t of [...primary, ...fallback]) {
      if (seenIds.has(t.id)) continue;
      const core = getCoreTrackKey(t);
      if (core !== '::' && seenCores.has(core)) continue;
      seenIds.add(t.id);
      if (core !== '::') seenCores.add(core);
      out.push(t);
      if (out.length >= max) break;
    }
    return out;
  };

  const makeCollage = (list: Track[]): string[] => {
    // Prefer official square studio covers before video thumbnails
    const officialUrls: string[] = [];
    const fallbackUrls: string[] = [];
    const seen = new Set<string>();
    for (const t of list) {
      const url = t.artwork?.imageUrl;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      if (!isVideoThumbnailUrl(url)) officialUrls.push(url);
      else fallbackUrls.push(url);
    }
    return [...officialUrls, ...fallbackUrls].slice(0, 4);
  };

  const describeMix = (list: Track[], fallback: string): string => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const t of list) {
      const artist = formatDisplayArtist(t.artist).split(',')[0]?.trim();
      const k = normalizeText(artist || '');
      if (!artist || !k || seen.has(k)) continue;
      seen.add(k);
      names.push(artist);
      if (names.length >= 3) break;
    }
    if (names.length === 0) return fallback;
    return names.length === 3 ? `${names[0]}, ${names[1]}, ${names[2]}` : names.join(' & ');
  };

  const usedArtUrls = new Set<string>();
  const makeArt = (
    list: Track[],
    palette: [string, string, string],
    motif: ArtworkVariant['motif'],
    monogram: string
  ): ArtworkVariant => {
    const pick =
      list.find((t) => t.artwork.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl) && !usedArtUrls.has(t.artwork.imageUrl)) ??
      list.find((t) => t.artwork.imageUrl && !usedArtUrls.has(t.artwork.imageUrl)) ??
      list.find((t) => Boolean(t.artwork.imageUrl));
    const img = pick?.artwork.imageUrl;
    if (img) usedArtUrls.add(img);
    return { imageUrl: img, palette, motif, monogram };
  };

  const youtubeTracks = playable.filter((t) => t.source === 'youtube' && Boolean(t.youtubeVideoId));
  const localCurated = playable.filter((t) => t.source === 'local');
  const jamendoTracks = playable.filter((t) => t.source === 'jamendo');

  const artistFocused = topArtist
    ? playable.filter((t) => normalizeText(t.artist).includes(normalizeText(topArtist)))
    : [];
  const genreFocused = topGenre
    ? playable.filter((t) => normalizeText(t.genre).includes(normalizeText(topGenre)))
    : [];

  const mix1Tracks = tasteProfile?.hasSignal
    ? pickUnique([...artistFocused, ...genreFocused, ...playable], basePlayable)
    : pickUnique(
        youtubeTracks.length > 0
          ? [...youtubeTracks, ...jamendoTracks, ...allAudius]
          : jamendoTracks.length > 0
          ? [...jamendoTracks, ...allAudius]
          : allAudius,
        playable
      );

  const mix2Tracks = pickUnique(
    youtubeTracks.length > 4
      ? [...jamendoTracks, ...allAudius, ...lateNight]
      : chartPreviews.length > 0
      ? chartPreviews
      : lateNight,
    playable
  );
  const mix3Tracks = pickUnique([...energy, ...localCurated], playable);
  const mix4Tracks = pickUnique(liked.length > 0 ? liked : lateNight, playable);

  const mixes: DailyMix[] = [
    {
      id: 'mix-youtube-main',
      title: 'Daily Mix 1',
      subtitle: describeMix(mix1Tracks, topGenre ? `${topGenre} & recent plays` : 'From your library'),
      tracks: mix1Tracks,
      accentLabel: tasteProfile?.hasSignal ? 'Your Taste' : 'Top Rotation',
      artwork: makeArt(mix1Tracks, ['#1c0910', '#4f1224', '#f06078'], 'waves', '01'),
      collageUrls: makeCollage(mix1Tracks),
    },
    {
      id: 'mix-charts',
      title: 'Daily Mix 2',
      subtitle: describeMix(mix2Tracks, 'Recent discoveries'),
      tracks: mix2Tracks,
      accentLabel: 'Fresh Finds',
      artwork: makeArt(mix2Tracks, ['#120b18', '#33153a', '#d01840'], 'horizon', '02'),
      collageUrls: makeCollage(mix2Tracks),
    },
    {
      id: 'mix-energy',
      title: 'Daily Mix 3',
      subtitle: describeMix(mix3Tracks, 'Upbeat picks'),
      tracks: mix3Tracks,
      accentLabel: 'High Energy',
      artwork: makeArt(mix3Tracks, ['#0c1218', '#1b2c3c', '#f06078'], 'rings', '03'),
      collageUrls: makeCollage(mix3Tracks),
    },
    {
      id: 'mix-favorites',
      title: 'Daily Mix 4',
      subtitle: describeMix(mix4Tracks, liked.length > 0 ? 'Saved favorites' : 'Late night cuts'),
      tracks: mix4Tracks,
      accentLabel: liked.length > 0 ? 'Favorites' : 'Late Night',
      artwork: makeArt(mix4Tracks, ['#1a0c0a', '#4a1814', '#f85038'], 'prism', '04'),
      collageUrls: makeCollage(mix4Tracks),
    },
  ];

  return mixes.filter((m) => m.tracks.length > 0);
}
