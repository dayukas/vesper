import type { ExportifyRow } from '../types/music';
import type {
  ParsedSpotifyUrl,
  SpotifyMetadataResponse,
} from '../services/spotifyImportService';

function safeHttpsImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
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

function pickSpotifyCoverUrl(
  entity: Record<string, unknown>,
  fallbackUrl?: string
): string | undefined {
  const visual = entity.visualIdentity as
    | { image?: Array<{ url?: string; maxWidth?: number }> }
    | undefined;
  if (Array.isArray(visual?.image) && visual.image.length > 0) {
    const valid = visual.image
      .map((img) => ({ url: safeHttpsImageUrl(img?.url), w: Number(img?.maxWidth || 0) }))
      .filter((img): img is { url: string; w: number } => Boolean(img.url))
      .sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }

  const coverArt = entity.coverArt as
    | { sources?: Array<{ url?: string; width?: number }> }
    | undefined;
  if (Array.isArray(coverArt?.sources) && coverArt.sources.length > 0) {
    const valid = coverArt.sources
      .map((src) => ({ url: safeHttpsImageUrl(src?.url), w: Number(src?.width || 0) }))
      .filter((src): src is { url: string; w: number } => Boolean(src.url))
      .sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }

  return safeHttpsImageUrl(fallbackUrl);
}

/**
 * Extracts Spotify's public embed entity JSON from `<script id="__NEXT_DATA__">`.
 * Matches `server.ts` 1:1 and never reads or returns Spotify audio previews.
 */
export function extractSpotifyEmbedEntity(html: string): Record<string, unknown> | null {
  if (typeof html !== 'string' || !html) return null;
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

/**
 * Builds a strictly metadata-only SpotifyMetadataResponse from public embed HTML
 * and/or oEmbed JSON. Omits any audioPreview / preview_url fields.
 */
export function buildSpotifyMetadataFromResponses(input: {
  parsed: ParsedSpotifyUrl;
  embedHtml?: string | null;
  oembedJson?: string | null;
}): SpotifyMetadataResponse | null {
  const { parsed, embedHtml, oembedJson } = input;

  let oembedData: { title?: unknown; thumbnail_url?: unknown } | null = null;
  if (oembedJson) {
    try {
      const candidate = JSON.parse(oembedJson) as unknown;
      if (candidate && typeof candidate === 'object') {
        oembedData = candidate as { title?: unknown; thumbnail_url?: unknown };
      }
    } catch {
      oembedData = null;
    }
  }

  const entity = embedHtml ? extractSpotifyEmbedEntity(embedHtml) : null;
  if (!oembedData && !entity) return null;

  const oembedTitle = cleanSpotifyText(oembedData?.title);
  const oembedThumb = safeHttpsImageUrl(oembedData?.thumbnail_url);

  if (entity) {
    const name =
      cleanSpotifyText(entity.name) ||
      cleanSpotifyText(entity.title) ||
      oembedTitle ||
      'Spotify Import';
    const subtitle = cleanSpotifyText(entity.subtitle);
    const releaseDate = extractReleaseDateString(entity.releaseDate);
    const coverUrl = pickSpotifyCoverUrl(entity, oembedThumb);
    const tracks: ExportifyRow[] = [];

    if (parsed.kind === 'track') {
      const artistsRaw = Array.isArray(entity.artists) ? entity.artists : [];
      const artistNames = artistsRaw
        .map((a) => cleanSpotifyText((a as { name?: unknown })?.name))
        .filter(Boolean)
        .join(', ');
      const rawDuration = Number(entity.duration);
      const durationMs =
        Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;

      tracks.push({
        trackUri: `spotify:track:${parsed.id}`,
        trackName: name,
        artistNames: artistNames || subtitle || 'Unknown Artist',
        albumName: name,
        durationMs,
        releaseDate,
        coverUrl,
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
        const durationMs =
          Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;

        tracks.push({
          trackUri: validUri,
          trackName: title,
          artistNames: artist,
          albumName: parsed.kind === 'album' ? name : 'Spotify Playlist',
          durationMs,
          coverUrl: parsed.kind === 'album' ? coverUrl : undefined,
          releaseDate: parsed.kind === 'album' ? releaseDate : undefined,
        });
      }
    }

    const truncated = parsed.kind === 'playlist' && tracks.length >= 100;
    const partial = tracks.length === 0 && Boolean(oembedTitle);

    return {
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
      tracks:
        partial && parsed.kind === 'track'
          ? [
              {
                trackUri: `spotify:track:${parsed.id}`,
                trackName: oembedTitle,
                artistNames: subtitle || 'Unknown Artist',
                albumName: oembedTitle,
                durationMs: 0,
                coverUrl,
                releaseDate,
              },
            ]
          : tracks,
      note: truncated
        ? 'Public Spotify embeds include up to 100 tracks without ISRC. Use Exportify CSV for full large playlists.'
        : partial
          ? 'Only summary metadata was available from Spotify. Use Exportify CSV to import the full tracklist.'
          : undefined,
    };
  }

  return {
    kind: parsed.kind,
    spotifyId: parsed.id,
    spotifyUrl: parsed.canonicalUrl,
    name: oembedTitle || 'Spotify Import',
    subtitle: '',
    coverUrl: oembedThumb,
    partial: true,
    truncated: false,
    totalReportedTracks: parsed.kind === 'track' ? 1 : 0,
    tracks:
      oembedTitle && parsed.kind === 'track'
        ? [
            {
              trackUri: `spotify:track:${parsed.id}`,
              trackName: oembedTitle,
              artistNames: 'Spotify Metadata',
              albumName: oembedTitle,
              durationMs: 0,
              coverUrl: oembedThumb,
            },
          ]
        : [],
    note: 'Spotify only returned basic oEmbed metadata for this link. For full tracklists with ISRC, import an Exportify CSV.',
  };
}
