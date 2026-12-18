import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EQSettings,
  ImportPreview,
  LibrarySourceFilter,
  NavRoute,
  Playlist,
  RepeatMode,
  RightPanelTab,
  Track,
} from './types/music';
import { SEED_TRACKS } from './data/mockCatalog';
import { createMockMusicService, DEFAULT_EQ } from './services/musicService';
import { audioEngine } from './services/audioEngine';
import { computeSmartShuffleOrder } from './utils/smartShuffle';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { RightPanel } from './components/RightPanel';
import { HomeView } from './components/HomeView';
import { ExploreView } from './components/ExploreView';
import { LibraryView } from './components/LibraryView';
import { RadioView } from './components/RadioView';
import { PlaylistView } from './components/PlaylistView';
import { SearchView } from './components/SearchView';
import {
  AddLocalFilesModal,
  CreatePlaylistModal,
  ImportCsvModal,
  SpotifyHandoffModal,
} from './components/Modals';

const musicService = createMockMusicService();
const SEED_IDS = new Set(SEED_TRACKS.map((t) => t.id));

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [tracks, setTracks] = useState<Track[]>(SEED_TRACKS);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [likedTrackIds, setLikedTrackIds] = useState<Set<string>>(new Set());
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // Navigation history stack
  const [history, setHistory] = useState<NavRoute[]>([{ view: 'home' }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const currentRoute = history[historyIndex];
  const [searchQuery, setSearchQuery] = useState('');

  // Right dock panel
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('lyrics');

  // Playback state
  const [queueIds, setQueueIds] = useState<string[]>(['loc-01', 'aud-02', 'loc-02', 'aud-01', 'loc-03']);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>('loc-01');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(14);
  const [volume, setVolume] = useState(0.72);
  const [muted, setMuted] = useState(false);
  const [smartShuffle, setSmartShuffle] = useState(true);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [eq, setEq] = useState<EQSettings>(DEFAULT_EQ);

  // Modals & toast feedback
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [addLocalOpen, setAddLocalOpen] = useState(false);
  const [spotifyTrack, setSpotifyTrack] = useState<Track | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Load initial state from MusicService (localStorage-backed mock ready for Tauri v2)
  useEffect(() => {
    musicService.loadInitialState().then((initial) => {
      setTracks(initial.tracks);
      setPlaylists(initial.playlists);
      setLikedTrackIds(new Set(initial.likedTrackIds));
      setRecentIds(initial.recentlyPlayedIds);
      setEq(initial.eq);
      setVolume(initial.volume);
      setSmartShuffle(initial.smartShuffle);
      setRepeatMode(initial.repeatMode);
      audioEngine.setEq(initial.eq);
      audioEngine.setVolume(initial.volume);
      setHydrated(true);
    });
  }, []);

  // Persist changes back through MusicService
  useEffect(() => {
    if (!hydrated) return;
    const customTracks = tracks.filter((t) => !SEED_IDS.has(t.id));
    musicService.saveState({
      customTracks,
      playlists,
      likedTrackIds: Array.from(likedTrackIds),
      recentlyPlayedIds: recentIds,
      eq,
      volume,
      smartShuffle,
      repeatMode,
    });
  }, [hydrated, tracks, playlists, likedTrackIds, recentIds, eq, volume, smartShuffle, repeatMode]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const currentTrack = currentTrackId ? trackById.get(currentTrackId) ?? null : null;
  const activeLyrics = useMemo(
    () => (currentTrackId ? musicService.getLyrics(currentTrackId) : []),
    [currentTrackId]
  );

  const queueTracks = useMemo(
    () => queueIds.map((id) => trackById.get(id)).filter((t): t is Track => Boolean(t)),
    [queueIds, trackById]
  );

  // Navigation helpers
  const navigate = useCallback((nextRoute: NavRoute) => {
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      return [...sliced, nextRoute];
    });
    setHistoryIndex((i) => i + 1);
    if (nextRoute.view === 'search') {
      setSearchQuery(nextRoute.query);
    }
  }, [historyIndex]);

  const goBack = () => {
    if (historyIndex > 0) setHistoryIndex((i) => i - 1);
  };

  const goForward = () => {
    if (historyIndex < history.length - 1) setHistoryIndex((i) => i + 1);
  };

  // Playback helpers
  const playTrack = useCallback((track: Track, contextTracks?: Track[]) => {
    if (!track.playable) {
      setSpotifyTrack(track);
      return;
    }

    setCurrentTrackId(track.id);
    setCurrentTimeSec(0);
    setIsPlaying(true);
    audioEngine.play(track, 0);

    setRecentIds((prev) => [track.id, ...prev.filter((id) => id !== track.id)].slice(0, 12));

    if (contextTracks && contextTracks.length > 0) {
      const playableContext = contextTracks.filter((t) => t.playable);
      if (smartShuffle && !track.isLive && playableContext.length > 2) {
        const shuffled = computeSmartShuffleOrder(playableContext, { currentTrackId: track.id });
        setQueueIds(shuffled.orderedTrackIds);
      } else {
        const rest = playableContext.filter((t) => t.id !== track.id).map((t) => t.id);
        setQueueIds([track.id, ...rest]);
      }
    } else {
      setQueueIds((prev) => {
        if (prev[0] === track.id) return prev;
        return [track.id, ...prev.filter((id) => id !== track.id)];
      });
    }
  }, [smartShuffle]);

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.play(currentTrack, currentTimeSec);
      setIsPlaying(true);
    }
  }, [currentTrack, isPlaying, currentTimeSec]);

  const handleNext = useCallback(() => {
    if (queueTracks.length === 0) return;
    if (repeatMode === 'one' && currentTrack) {
      setCurrentTimeSec(0);
      audioEngine.play(currentTrack, 0);
      setIsPlaying(true);
      return;
    }
    const idx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : -1;
    const nextTrack = queueTracks[idx + 1] ?? (repeatMode === 'all' ? queueTracks[0] : null);
    if (nextTrack) {
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      audioEngine.play(nextTrack, 0);
      setRecentIds((prev) => [nextTrack.id, ...prev.filter((id) => id !== nextTrack.id)].slice(0, 12));
    } else {
      audioEngine.pause();
      setIsPlaying(false);
      setCurrentTimeSec(0);
    }
  }, [queueTracks, repeatMode, currentTrack, currentTrackId]);

  const handlePrev = useCallback(() => {
    if (currentTimeSec > 4 && currentTrack) {
      setCurrentTimeSec(0);
      audioEngine.seek(0);
      return;
    }
    if (queueTracks.length === 0) return;
    const idx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : 0;
    const prevTrack = queueTracks[idx - 1] ?? queueTracks[queueTracks.length - 1];
    if (prevTrack) {
      setCurrentTrackId(prevTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      audioEngine.play(prevTrack, 0);
    }
  }, [currentTimeSec, currentTrack, queueTracks, currentTrackId]);

  // Smooth playback clock while playing
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.isLive) return;
    const interval = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = prev + 0.5;
        if (next >= currentTrack.durationSec) {
          handleNext();
          return 0;
        }
        return next;
      });
    }, 500);
    return () => window.clearInterval(interval);
  }, [isPlaying, currentTrack, handleNext]);

  // Global spacebar play/pause shortcut (ignores form inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay]);

  const handleSeek = (sec: number) => {
    if (!currentTrack || currentTrack.isLive) return;
    const clamped = Math.max(0, Math.min(currentTrack.durationSec, sec));
    setCurrentTimeSec(clamped);
    audioEngine.seek(clamped);
  };

  const handleVolumeChange = (vol: number) => {
    setVolume(vol);
    setMuted(vol === 0);
    audioEngine.setVolume(vol);
    audioEngine.setMuted(vol === 0);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    audioEngine.setMuted(nextMuted);
  };

  const handleEqChange = (nextEq: EQSettings) => {
    setEq(nextEq);
    audioEngine.setEq(nextEq);
  };

  const handleToggleSmartShuffle = () => {
    setSmartShuffle((prev) => {
      const next = !prev;
      if (next && queueTracks.length > 2) {
        const shuffled = computeSmartShuffleOrder(queueTracks, { currentTrackId: currentTrackId ?? undefined });
        setQueueIds(shuffled.orderedTrackIds);
        showToast('Smart Shuffle enabled — balanced artist spacing.');
      } else {
        showToast(next ? 'Smart Shuffle enabled.' : 'Smart Shuffle off.');
      }
      return next;
    });
  };

  const handleSmartShufflePlay = (contextTracks: Track[]) => {
    const playable = contextTracks.filter((t) => t.playable);
    if (playable.length === 0) return;
    const shuffled = computeSmartShuffleOrder(playable);
    setSmartShuffle(true);
    setQueueIds(shuffled.orderedTrackIds);
    const first = trackById.get(shuffled.orderedTrackIds[0]);
    if (first) {
      setCurrentTrackId(first.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      audioEngine.play(first, 0);
      setRecentIds((prev) => [first.id, ...prev.filter((id) => id !== first.id)].slice(0, 12));
    }
    showToast(`Smart Shuffling ${shuffled.orderedTrackIds.length} tracks.`);
  };

  const handleCycleRepeat = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const handleToggleLike = (trackId: string) => {
    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  };

  const handlePlayNext = (trackId: string) => {
    const track = trackById.get(trackId);
    if (!track || !track.playable) return;
    setQueueIds((prev) => {
      const filtered = prev.filter((id) => id !== trackId);
      if (currentTrackId && filtered[0] === currentTrackId) {
        return [filtered[0], trackId, ...filtered.slice(1)];
      }
      return [trackId, ...filtered];
    });
    showToast(`Added "${track.title}" to play next.`);
  };

  const handleMoveQueueItem = (index: number, direction: 'up' | 'down') => {
    setQueueIds((prev) => {
      const next = [...prev];
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleRemoveQueueItem = (index: number) => {
    setQueueIds((prev) => prev.filter((_, i) => i !== index));
  };

  const handleClearQueue = () => {
    setQueueIds(currentTrackId ? [currentTrackId] : []);
  };

  const handleToggleRightPanel = (tab: RightPanelTab) => {
    if (rightPanelOpen && rightPanelTab === tab) {
      setRightPanelOpen(false);
    } else {
      setRightPanelTab(tab);
      setRightPanelOpen(true);
    }
  };

  // Playlist operations
  const handleCreatePlaylist = (name: string, description: string) => {
    const now = new Date().toISOString().slice(0, 10);
    const pl: Playlist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      description,
      trackIds: [],
      createdAt: now,
      updatedAt: now,
      origin: 'user',
      artwork: {
        palette: ['#18080e', '#381321', '#f06078'],
        motif: 'prism',
        monogram: name.slice(0, 2).toUpperCase(),
      },
    };
    setPlaylists((prev) => [pl, ...prev]);
    setCreatePlaylistOpen(false);
    navigate({ view: 'playlist', playlistId: pl.id });
    showToast(`Created playlist "${name}".`);
  };

  const handleAddToPlaylist = (trackId: string, playlistId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.trackIds.includes(trackId)) return pl;
        return {
          ...pl,
          trackIds: [...pl.trackIds, trackId],
          updatedAt: new Date().toISOString().slice(0, 10),
        };
      })
    );
    const plName = playlists.find((p) => p.id === playlistId)?.name ?? 'playlist';
    showToast(`Added to ${plName}.`);
  };

  const handleMovePlaylistTrack = (playlistId: string, index: number, direction: 'up' | 'down') => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const ids = [...pl.trackIds];
        const target = direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= ids.length) return pl;
        [ids[index], ids[target]] = [ids[target], ids[index]];
        return { ...pl, trackIds: ids };
      })
    );
  };

  const handleRemovePlaylistTrack = (playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) }
          : pl
      )
    );
  };

  const handleDeletePlaylist = (playlistId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    navigate({ view: 'library', sourceFilter: 'all' });
    if (target) showToast(`Deleted "${target.name}".`);
  };

  const handleExportCsv = (playlist: Playlist) => {
    const csv = musicService.exportPlaylistCsv(playlist, tracks);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${playlist.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported "${playlist.name}.csv".`);
  };

  const handleConfirmImport = (preview: ImportPreview) => {
    const { playlist, newTracks } = musicService.materializeImport(preview, tracks);
    if (newTracks.length > 0) {
      setTracks((prev) => [...prev, ...newTracks]);
    }
    setPlaylists((prev) => [playlist, ...prev]);
    setImportModalOpen(false);
    navigate({ view: 'playlist', playlistId: playlist.id });
    showToast(
      `Imported "${playlist.name}" (${preview.matchedCount} matched, ${preview.unmatchedCount} unmatched).`
    );
  };

  const handleAddLocalTracks = (newTracks: Track[]) => {
    setTracks((prev) => [...newTracks, ...prev]);
    navigate({ view: 'library', sourceFilter: 'local' });
    showToast(`Indexed ${newTracks.length} local audio ${newTracks.length === 1 ? 'file' : 'files'}.`);
  };

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (q.trim()) {
      if (currentRoute.view === 'search') {
        setHistory((prev) =>
          prev.map((r, i) => (i === historyIndex ? { view: 'search', query: q } : r))
        );
      } else {
        navigate({ view: 'search', query: q });
      }
    } else if (currentRoute.view === 'search') {
      navigate({ view: 'home' });
    }
  };

  const searchResults = useMemo(
    () =>
      currentRoute.view === 'search'
        ? musicService.search(currentRoute.query, tracks, playlists)
        : { query: '', tracks: [], playlists: [], stations: [] },
    [currentRoute, tracks, playlists]
  );

  const activePlaylist =
    currentRoute.view === 'playlist'
      ? playlists.find((p) => p.id === currentRoute.playlistId) ?? null
      : null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#070709] text-[#FCFCFC]">
      {/* Main Desktop Workspace Row */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          route={currentRoute}
          tracks={tracks}
          playlists={playlists}
          likedCount={likedTrackIds.size}
          onNavigate={navigate}
          onOpenImportCsv={() => setImportModalOpen(true)}
          onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
          onOpenAddLocal={() => setAddLocalOpen(true)}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar
            searchQuery={searchQuery}
            canGoBack={historyIndex > 0}
            canGoForward={historyIndex < history.length - 1}
            rightPanelOpen={rightPanelOpen}
            rightPanelTab={rightPanelTab}
            onGoBack={goBack}
            onGoForward={goForward}
            onSearchChange={handleSearchChange}
            onSearchSubmit={(q) => q.trim() && navigate({ view: 'search', query: q })}
            onToggleRightPanel={handleToggleRightPanel}
            onOpenAddLocal={() => setAddLocalOpen(true)}
          />

          <main className="min-h-0 flex-1 overflow-y-auto bg-[#070709]">
            {currentRoute.view === 'home' && (
              <HomeView
                tracks={tracks}
                playlists={playlists}
                recentIds={recentIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onNavigate={navigate}
                onOpenSpotify={setSpotifyTrack}
              />
            )}

            {currentRoute.view === 'explore' && (
              <ExploreView
                tracks={tracks}
                playlists={playlists}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                likedTrackIds={likedTrackIds}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onNavigate={navigate}
              />
            )}

            {currentRoute.view === 'library' && (
              <LibraryView
                tracks={tracks}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                sourceFilter={currentRoute.sourceFilter ?? 'all'}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onSourceFilterChange={(filter: LibrarySourceFilter) =>
                  navigate({ view: 'library', sourceFilter: filter })
                }
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onOpenImportCsv={() => setImportModalOpen(true)}
                onOpenAddLocal={() => setAddLocalOpen(true)}
              />
            )}

            {currentRoute.view === 'radio' && (
              <RadioView
                tracks={tracks}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
              />
            )}

            {currentRoute.view === 'playlist' && activePlaylist && (
              <PlaylistView
                playlist={activePlaylist}
                allTracks={tracks}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onMoveTrack={handleMovePlaylistTrack}
                onRemoveTrack={handleRemovePlaylistTrack}
                onDeletePlaylist={handleDeletePlaylist}
                onExportCsv={handleExportCsv}
              />
            )}

            {currentRoute.view === 'search' && (
              <SearchView
                results={searchResults}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onNavigate={navigate}
              />
            )}
          </main>
        </div>

        {rightPanelOpen && (
          <RightPanel
            tab={rightPanelTab}
            currentTrack={currentTrack}
            currentTimeSec={currentTimeSec}
            lyrics={activeLyrics}
            queueTracks={queueTracks}
            smartShuffle={smartShuffle}
            onTabChange={setRightPanelTab}
            onClose={() => setRightPanelOpen(false)}
            onSeek={handleSeek}
            onPlayFromQueue={(t) => playTrack(t)}
            onMoveQueueItem={handleMoveQueueItem}
            onRemoveQueueItem={handleRemoveQueueItem}
            onClearQueue={handleClearQueue}
            onToggleSmartShuffle={handleToggleSmartShuffle}
          />
        )}
      </div>

      {/* Persistent Transport Bar */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        durationSec={currentTrack?.durationSec ?? 0}
        volume={volume}
        muted={muted}
        smartShuffle={smartShuffle}
        repeatMode={repeatMode}
        isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
        rightPanelOpen={rightPanelOpen}
        rightPanelTab={rightPanelTab}
        eq={eq}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onToggleSmartShuffle={handleToggleSmartShuffle}
        onCycleRepeat={handleCycleRepeat}
        onToggleLike={() => currentTrack && handleToggleLike(currentTrack.id)}
        onToggleRightPanel={handleToggleRightPanel}
        onEqChange={handleEqChange}
      />

      {/* Modals */}
      {importModalOpen && (
        <ImportCsvModal
          catalog={tracks}
          previewFn={musicService.previewExportifyImport}
          onConfirmImport={handleConfirmImport}
          onClose={() => setImportModalOpen(false)}
        />
      )}

      {createPlaylistOpen && (
        <CreatePlaylistModal
          onCreate={handleCreatePlaylist}
          onClose={() => setCreatePlaylistOpen(false)}
        />
      )}

      {addLocalOpen && (
        <AddLocalFilesModal
          onAddTracks={handleAddLocalTracks}
          onClose={() => setAddLocalOpen(false)}
        />
      )}

      {spotifyTrack && (
        <SpotifyHandoffModal
          track={spotifyTrack}
          onSearchAlternatives={(q) => handleSearchChange(q)}
          onClose={() => setSpotifyTrack(null)}
        />
      )}

      {/* Subtle Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-[102px] left-1/2 z-50 -translate-x-1/2 rounded-full border border-[#303038] bg-[#1b1b21] px-4 py-2 text-[12.5px] font-medium text-[#FCFCFC] shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
