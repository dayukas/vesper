import type { ArtworkVariant, Track } from '../types/music';
import { normalizeText } from './formatters';

export type MoodId = 'all' | 'focus' | 'late-night' | 'energy' | 'chill';

export interface DailyMix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  artwork: ArtworkVariant;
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
 * Generates up to 4 Spotify-style Daily Mixes dynamically from live Audius full streams,
 * real Top Chart previews, user favorites, and local library tracks.
 */
export function buildDailyMixes(tracks: Track[], likedTrackIds: Set<string>): DailyMix[] {
  const playable = prioritizeRealStreams(tracks.filter((t) => t.playable && t.source !== 'radio'));
  if (playable.length === 0) return [];

  const liveAudius = playable.filter((t) => t.source === 'audius' && t.id.startsWith('aud-live-'));
  const allAudius = liveAudius.length > 0 ? liveAudius : playable.filter((t) => t.source === 'audius');
  const chartPreviews = playable.filter((t) => t.source === 'preview');
  const liked = playable.filter((t) => likedTrackIds.has(t.id));
  const lateNight = filterTracksByMood(playable, 'late-night');
  const energy = filterTracksByMood(playable, 'energy');

  const pickUnique = (primary: Track[], fallback: Track[], max = 12): Track[] => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of [...primary, ...fallback]) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= max) break;
    }
    return out;
  };

  const usedArtUrls = new Set<string>();
  const makeArt = (
    list: Track[],
    palette: [string, string, string],
    motif: ArtworkVariant['motif'],
    monogram: string
  ): ArtworkVariant => {
    const pick =
      list.find((t) => t.artwork.imageUrl && !usedArtUrls.has(t.artwork.imageUrl)) ??
      list.find((t) => Boolean(t.artwork.imageUrl));
    const img = pick?.artwork.imageUrl;
    if (img) usedArtUrls.add(img);
    return { imageUrl: img, palette, motif, monogram };
  };

  const youtubeTracks = playable.filter((t) => t.source === 'youtube' && Boolean(t.youtubeVideoId));
  const localCurated = playable.filter((t) => t.source === 'local');
  const jamendoTracks = playable.filter((t) => t.source === 'jamendo');

  const mix1Tracks = pickUnique(
    youtubeTracks.length > 0
      ? [...youtubeTracks, ...jamendoTracks, ...allAudius]
      : jamendoTracks.length > 0
      ? [...jamendoTracks, ...allAudius]
      : allAudius,
    playable
  );
  const mix2Tracks = pickUnique(
    youtubeTracks.length > 4
      ? [...jamendoTracks, ...allAudius]
      : chartPreviews.length > 0
      ? chartPreviews
      : lateNight,
    playable
  );
  const mix3Tracks = pickUnique([...localCurated, ...energy], playable);
  const mix4Tracks = pickUnique(liked.length > 0 ? liked : lateNight, playable);

  const mixes: DailyMix[] = [
    {
      id: 'mix-youtube-main',
      title: 'Daily Mix 1',
      subtitle:
        youtubeTracks.length > 0
          ? 'Full-length YouTube Music trending hits'
          : jamendoTracks.length > 0
          ? 'Creative Commons & independent live streams'
          : liveAudius.length > 0
          ? 'Full-length live Audius 320 kbps streams'
          : 'Independent Audius rotation',
      tracks: mix1Tracks,
      accentLabel:
        youtubeTracks.length > 0
          ? 'YouTube Music'
          : jamendoTracks.length > 0
          ? 'Jamendo & Live'
          : liveAudius.length > 0
          ? 'Live Audius'
          : 'Audius Mix',
      artwork: makeArt(mix1Tracks, ['#1c0910', '#4f1224', '#f06078'], 'waves', '01'),
    },
    {
      id: 'mix-charts',
      title: 'Daily Mix 2',
      subtitle:
        youtubeTracks.length > 4 && (jamendoTracks.length > 0 || allAudius.length > 0)
          ? 'Full-length Jamendo & Audius streams'
          : chartPreviews.length > 0
          ? 'Top chart hits right now (30s previews)'
          : 'Nocturnal synthwave & midnight cuts',
      tracks: mix2Tracks,
      accentLabel:
        youtubeTracks.length > 4 && (jamendoTracks.length > 0 || allAudius.length > 0)
          ? 'Indie Streams'
          : chartPreviews.length > 0
          ? 'Top Charts'
          : 'Late Night',
      artwork: makeArt(mix2Tracks, ['#120b18', '#33153a', '#d01840'], 'horizon', '02'),
    },
    {
      id: 'mix-energy',
      title: 'Daily Mix 3',
      subtitle: 'High-energy electronic, house, & club drops',
      tracks: mix3Tracks,
      accentLabel: 'High Energy',
      artwork: makeArt(mix3Tracks, ['#0c1218', '#1b2c3c', '#f06078'], 'rings', '03'),
    },
    {
      id: 'mix-favorites',
      title: 'Daily Mix 4',
      subtitle: liked.length > 0 ? 'Built from your liked tracks & top plays' : 'Late night grooves & deep cuts',
      tracks: mix4Tracks,
      accentLabel: liked.length > 0 ? 'Your Likes' : 'Late Night',
      artwork: makeArt(mix4Tracks, ['#1a0c0a', '#4a1814', '#f85038'], 'prism', '04'),
    },
  ];

  return mixes.filter((m) => m.tracks.length > 0);
}
