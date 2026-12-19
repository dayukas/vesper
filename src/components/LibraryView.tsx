import { useMemo, useState } from 'react';
import { Disc3, FileUp, FolderPlus, Loader2, Play, Search, Shuffle } from 'lucide-react';
import type {
  AlbumSummary,
  LibrarySourceFilter,
  Playlist,
  SortDirection,
  SortField,
  Track,
} from '../types/music';
import { formatTotalDuration, normalizeText } from '../utils/formatters';
import { buildLibraryAlbums } from '../services/musicService';
import { musicBrainzService } from '../services/musicBrainzService';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface LibraryViewProps {
  tracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  sourceFilter: LibrarySourceFilter;
  currentTrackId: string | null;
  isPlaying: boolean;
  onSourceFilterChange: (filter: LibrarySourceFilter) => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack: (track: Track) => void;
  onOpenImportCsv: () => void;
  onOpenAddLocal: () => void;
}

const FILTER_TABS: Array<{ id: LibrarySourceFilter; label: string }> = [
  { id: 'all', label: 'All Sources' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'audius', label: 'Audius' },
  { id: 'jamendo', label: 'Jamendo' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'albums', label: 'Albums' },
  { id: 'preview', label: 'Previews' },
  { id: 'local', label: 'Local' },
  { id: 'liked', label: 'Favorites' },
  { id: 'unmatched', label: 'Unmatched' },
];

export function LibraryView({
  tracks,
  playlists,
  likedTrackIds,
  sourceFilter,
  currentTrackId,
  isPlaying,
  onSourceFilterChange,
  onOpenAlbum,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onOpenImportCsv,
  onOpenAddLocal,
}: LibraryViewProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('source');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  // Online MusicBrainz album search state
  const [mbQuery, setMbQuery] = useState('');
  const [mbResults, setMbResults] = useState<AlbumSummary[]>([]);
  const [mbLoading, setMbLoading] = useState(false);
  const [mbSearched, setMbSearched] = useState(false);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const localAlbums = useMemo(() => buildLibraryAlbums(tracks), [tracks]);

  const counts = useMemo(() => ({
    all: tracks.length,
    albums: localAlbums.length + mbResults.length,
    youtube: tracks.filter((t) => t.source === 'youtube').length,
    audius: tracks.filter((t) => t.source === 'audius').length,
    jamendo: tracks.filter((t) => t.source === 'jamendo').length,
    deezer: tracks.filter((t) => t.source === 'deezer').length,
    local: tracks.filter((t) => t.source === 'local').length,
    preview: tracks.filter((t) => t.source === 'preview').length,
    liked: tracks.filter((t) => likedTrackIds.has(t.id)).length,
    imported: tracks.filter((t) => t.source === 'imported').length,
    unmatched: tracks.filter((t) => !t.playable && t.source === 'imported').length,
  }), [tracks, likedTrackIds, localAlbums.length, mbResults.length]);

  const filteredTracks = useMemo(() => {
    const q = normalizeText(localFilter);
    const list = tracks.filter((t) => {
      if (sourceFilter === 'youtube' && t.source !== 'youtube') return false;
      if (sourceFilter === 'local' && t.source !== 'local') return false;
      if (sourceFilter === 'audius' && t.source !== 'audius') return false;
      if (sourceFilter === 'jamendo' && t.source !== 'jamendo') return false;
      if (sourceFilter === 'deezer' && t.source !== 'deezer') return false;
      if (sourceFilter === 'preview' && t.source !== 'preview') return false;
      if (sourceFilter === 'imported' && t.source !== 'imported') return false;
      if (sourceFilter === 'unmatched' && (t.playable || t.source !== 'imported')) return false;
      if (sourceFilter === 'liked' && !likedTrackIds.has(t.id)) return false;
      if (!q) return true;
      return normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q);
    });

    const sourceRank: Record<Track['source'], number> = {
      youtube: 0,
      audius: 1,
      jamendo: 2,
      deezer: 3,
      preview: 4,
      radio: 5,
      local: 6,
      imported: 7,
    };
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * mult;
        case 'artist':
          return a.artist.localeCompare(b.artist) * mult;
        case 'album':
          return a.album.localeCompare(b.album) * mult;
        case 'duration':
          return (a.durationSec - b.durationSec) * mult;
        case 'source': {
          const diff = (sourceRank[a.source] ?? 9) - (sourceRank[b.source] ?? 9);
          return diff !== 0 ? diff * mult : a.title.localeCompare(b.title);
        }
        case 'plays':
          return (a.plays - b.plays) * mult;
      }
    });
  }, [tracks, sourceFilter, localFilter, sortField, sortDir, likedTrackIds]);

  const handleMbSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mbQuery.trim();
    if (!q) return;
    setMbLoading(true);
    setMbSearched(true);
    const results = await musicBrainzService.searchAlbums(q, 12);
    setMbResults(results);
    setMbLoading(false);
  };

  const playableFiltered = filteredTracks.filter((t) => t.playable);

  const filteredLocalAlbums = useMemo(() => {
    const q = normalizeText(localFilter);
    if (!q) return localAlbums;
    return localAlbums.filter((a) => normalizeText(`${a.title} ${a.artist} ${a.genre ?? ''}`).includes(q));
  }, [localAlbums, localFilter]);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-5 px-5 py-6 pb-12 xl:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Library
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#707070] tabular-nums">
            {sourceFilter === 'albums' ? (
              <>
                <span className="whitespace-nowrap">{localAlbums.length} library albums</span>
                {mbResults.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">{mbResults.length} online results</span>
                  </>
                )}
              </>
            ) : (
              <>
                <span className="whitespace-nowrap">{filteredTracks.length} items</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">{playableFiltered.length} playable</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">{formatTotalDuration(filteredTracks)}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddLocal}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-[#28282C] bg-[#16161b] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:border-[#3a3a42] hover:bg-[#242428] whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#B8B8C0]" aria-hidden="true" />
            <span>Add Files</span>
          </button>

          <button
            type="button"
            onClick={onOpenImportCsv}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-[#28282C] bg-[#16161b] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:border-[#3a3a42] hover:bg-[#242428] whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            <span>Import CSV</span>
          </button>

          {sourceFilter !== 'albums' && (
            <button
              type="button"
              onClick={() => playableFiltered[0] && onPlayTrack(playableFiltered[0], playableFiltered)}
              disabled={playableFiltered.length === 0}
              className="vesper-crimson-glow inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-all hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:shadow-none whitespace-nowrap"
            >
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Play All</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="space-y-3 border-b border-white/[0.06] pb-3.5">
        <div
          className="no-scrollbar flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Filter library by source"
        >
          {FILTER_TABS.map((tab) => {
            const active = sourceFilter === tab.id;
            const count = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSourceFilterChange(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all whitespace-nowrap ${
                  active
                    ? 'border-[#D01840]/50 bg-[#24161b] text-[#FCFCFC] shadow-[0_0_16px_-8px_rgba(208,24,64,0.8)]'
                    : 'border-[#222228] bg-[#101015] text-[#B8B8C0] hover:border-[#34343c] hover:bg-[#18181f] hover:text-[#FCFCFC]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-[#F06078]' : 'text-[#707070]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative min-w-[180px] max-w-[320px] flex-1">
            <label htmlFor="library-filter-input" className="sr-only">
              Filter library
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
              aria-hidden="true"
            />
            <input
              id="library-filter-input"
              type="search"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder="Filter tracks, artists, albums..."
              className="h-8.5 w-full rounded-full border border-[#242428] bg-[#121216] pr-3 pl-8.5 text-[12px] text-[#FCFCFC] placeholder-[#707070] transition-colors focus:border-[#D01840]/60 focus:bg-[#1b1b22] focus:outline-none"
            />
          </div>

          {sourceFilter !== 'albums' && (
            <button
              type="button"
              onClick={() => onSmartShufflePlay(playableFiltered)}
              disabled={playableFiltered.length < 2}
              aria-label="Smart shuffle filtered tracks"
              title="Smart Shuffle"
              className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-[#242428] bg-[#121216] px-3.5 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:border-[#3a3a42] hover:bg-[#242428] hover:text-[#F06078] disabled:opacity-35 whitespace-nowrap"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shuffle</span>
            </button>
          )}
        </div>
      </div>

      {/* Albums View (Library + Online MusicBrainz / Cover Art Archive) */}
      {sourceFilter === 'albums' ? (
        <div className="space-y-8">
          {/* MusicBrainz Online Album Search */}
          <section className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-[#FCFCFC]">
                  Discover Albums Online
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#707070]">
                  Search real albums, release years, tracklists, and cover art via MusicBrainz &amp; Cover Art Archive.
                </p>
              </div>
              <form onSubmit={handleMbSearch} className="flex w-full max-w-md items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={mbQuery}
                    onChange={(e) => setMbQuery(e.target.value)}
                    placeholder="e.g., Mezzanine, Daft Punk, Tycho..."
                    aria-label="Search MusicBrainz albums"
                    className="h-9.5 w-full rounded-full border border-[#28282C] bg-[#16161b] pr-3 pl-9.5 text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={mbLoading || !mbQuery.trim()}
                  className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
                >
                  {mbLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>Search</span>
                </button>
              </form>
            </div>

            {mbSearched && (
              <div className="mt-5">
                {mbLoading ? (
                  <p className="py-6 text-center text-[13px] text-[#707070]">
                    Querying MusicBrainz (rate-limited at ~1 req/sec)...
                  </p>
                ) : mbResults.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[#707070]">
                    No online albums returned. You may be offline or try a different search term.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                    {mbResults.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => onOpenAlbum(album)}
                        className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#121217] p-3 text-left hover:border-[#F06078]/45 hover:bg-[#181820]"
                      >
                        <div className="w-full overflow-hidden rounded-xl">
                          <div className="w-full transition-transform duration-300 group-hover:scale-[1.04]">
                            <Artwork
                              artwork={{
                                imageUrl: album.coverUrl,
                                palette: album.palette,
                                motif: album.motif,
                                monogram: album.monogram,
                              }}
                              alt={album.title}
                              sizeClass="w-full aspect-square"
                              roundedClass="rounded-xl"
                            />
                          </div>
                        </div>
                        <span className="mt-3 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                          {album.title}
                        </span>
                        <span className="mt-0.5 truncate text-[12px] text-[#B8B8C0]">
                          {album.artist}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[#707070] tabular-nums">
                          <span className="text-[#F06078]">MusicBrainz</span>
                          {album.year && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{album.year}</span>
                            </>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Local / Library Albums Grid */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-semibold text-[#FCFCFC]">
              In Your Library
            </h2>
            {filteredLocalAlbums.length === 0 ? (
              <p className="rounded-2xl border border-white/[0.06] bg-[#0e0e13] py-12 text-center text-[13px] text-[#707070]">
                No library albums match your filter.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {filteredLocalAlbums.map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => onOpenAlbum(album)}
                    className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#0f0f14] p-3 text-left hover:border-white/[0.14] hover:bg-[#17171f]"
                  >
                    <div className="w-full overflow-hidden rounded-xl">
                      <div className="w-full transition-transform duration-300 group-hover:scale-[1.04]">
                        <Artwork
                          artwork={{
                            imageUrl: album.coverUrl,
                            palette: album.palette,
                            motif: album.motif,
                            monogram: album.monogram,
                          }}
                          alt={album.title}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-xl"
                        />
                      </div>
                    </div>
                    <span className="mt-3 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                      {album.title}
                    </span>
                    <span className="mt-0.5 truncate text-[12px] text-[#B8B8C0]">
                      {album.artist}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[#707070] tabular-nums">
                      <span className="capitalize">{album.source}</span>
                      <span aria-hidden="true">·</span>
                      <span>{album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}</span>
                      {album.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{album.year}</span>
                        </>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          {/* Unmatched Action Hint */}
          {sourceFilter === 'unmatched' && filteredTracks.length > 0 && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#2c1f24] bg-[#140e12] px-4 py-2.5 text-[12.5px] text-[#B8B8C0]">
              <span>
                Each unmatched track can be linked to a local audio file, searched/matched on Audius, or opened directly in Spotify.
              </span>
              <span className="shrink-0 font-mono text-[11.5px] text-[#F85038] tabular-nums">
                {filteredTracks.length} pending
              </span>
            </div>
          )}

          {/* Track Table */}
          <TrackTable
            tracks={filteredTracks}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedTrackIds={likedTrackIds}
            playlists={playlists}
            sortField={sortField}
            sortDir={sortDir}
            onSort={handleSort}
            onPlayTrack={onPlayTrack}
            onTogglePlay={onTogglePlay}
            onToggleLike={onToggleLike}
            onPlayNext={onPlayNext}
            onAddToPlaylist={onAddToPlaylist}
            onOpenSpotify={onOpenSpotify}
            onLinkTrack={onLinkTrack}
            emptyMessage={
              sourceFilter === 'unmatched'
                ? 'No unmatched imported tracks. Everything is playable inside Vesper.'
                : sourceFilter === 'youtube'
                ? 'No YouTube tracks loaded yet. Search mainstream songs in the top bar or Explore to play full songs live.'
                : sourceFilter === 'deezer'
                ? 'No Deezer previews loaded yet. Search any artist or album to discover covers and 30s previews.'
                : sourceFilter === 'jamendo'
                ? 'No Jamendo tracks loaded yet. Search Jamendo in Explore to stream Creative Commons releases.'
                : 'No tracks match your current filter.'
            }
          />
        </>
      )}
    </div>
  );
}
