import { useEffect, useMemo, useState } from 'react';
import { Crown, Globe, Loader2, LogIn, Trash2, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import {
  COMMUNITY_GENRE_OPTIONS,
  COMMUNITY_LIMITS,
  extractCommunityCoverUrls,
  filterPublishableTracks,
  type PublicPlaylistDoc,
} from '../utils/communityPlaylist';
import { Artwork } from './Artwork';
import { ResilientCoverImg } from './ResilientCoverImg';

interface CommunityPublishModalProps {
  open: boolean;
  isSignedIn: boolean;
  authBusy?: boolean;
  playlists: Playlist[];
  allTracks: Track[];
  initialPlaylistId?: string | null;
  existingBySourceId: Record<string, PublicPlaylistDoc>;
  creatorName: string;
  isAppOwner?: boolean;
  onSignIn?: () => void;
  onPublish: (params: {
    playlist: Playlist;
    tracks: Track[];
    name: string;
    description: string;
    genre: string;
    existingPublicId?: string;
  }) => Promise<void>;
  onUnpublish: (publicId: string, playlistName: string) => Promise<void>;
  onClose: () => void;
}

export function CommunityPublishModal({
  open,
  isSignedIn,
  authBusy = false,
  playlists,
  allTracks,
  initialPlaylistId = null,
  existingBySourceId,
  creatorName,
  isAppOwner = false,
  onSignIn,
  onPublish,
  onUnpublish,
  onClose,
}: CommunityPublishModalProps) {
  const publishablePlaylists = useMemo(
    () => playlists.filter((pl) => pl.trackIds.length > 0),
    [playlists]
  );

  const [selectedId, setSelectedId] = useState<string>('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [genre, setGenre] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trackById = useMemo(
    () => new Map(allTracks.map((t) => [t.id, t])),
    [allTracks]
  );

  useEffect(() => {
    if (!open) return;
    const preferred =
      (initialPlaylistId && playlists.some((p) => p.id === initialPlaylistId)
        ? initialPlaylistId
        : publishablePlaylists[0]?.id ?? playlists[0]?.id) || '';
    setSelectedId(preferred);
    setError(null);
    setSubmitting(false);
    setUnpublishing(false);
  }, [open, initialPlaylistId, playlists, publishablePlaylists]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedId) ?? null,
    [playlists, selectedId]
  );

  const existingDoc = selectedPlaylist ? existingBySourceId[selectedPlaylist.id] : undefined;

  useEffect(() => {
    if (!open || !selectedPlaylist) return;
    setName(existingDoc?.name ?? selectedPlaylist.name);
    setDescription(existingDoc?.description ?? selectedPlaylist.description ?? '');
    setGenre(existingDoc?.genre ?? '');
    setError(null);
  }, [open, selectedPlaylist?.id, existingDoc?.publicId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !unpublishing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, unpublishing, onClose]);

  const orderedTracks = useMemo(() => {
    if (!selectedPlaylist) return [];
    return selectedPlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [selectedPlaylist, trackById]);

  const filterSummary = useMemo(
    () => filterPublishableTracks(orderedTracks),
    [orderedTracks]
  );

  const previewCovers = useMemo(() => {
    if (selectedPlaylist?.artwork?.imageUrl) return [selectedPlaylist.artwork.imageUrl];
    return extractCommunityCoverUrls(filterSummary.tracks, 4);
  }, [selectedPlaylist?.artwork?.imageUrl, filterSummary.tracks]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onSignIn?.();
      return;
    }
    if (!selectedPlaylist) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Give your Darbe playlist a title.');
      return;
    }
    if (filterSummary.tracks.length === 0) {
      setError('This playlist needs at least one playable online song to be shared publicly.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onPublish({
        playlist: selectedPlaylist,
        tracks: orderedTracks,
        name: trimmedName,
        description: description.trim(),
        genre: genre.trim(),
        existingPublicId: existingDoc?.publicId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish this playlist.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnpublish = async () => {
    if (!existingDoc) return;
    setUnpublishing(true);
    setError(null);
    try {
      await onUnpublish(existingDoc.publicId, existingDoc.name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unpublish this playlist.');
    } finally {
      setUnpublishing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="community-publish-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting && !unpublishing) onClose();
      }}
    >
      <div className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-[0_32px_90px_rgba(0,0,0,0.85)]">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="community-publish-title"
                className="flex items-center gap-2 font-display text-[17px] font-bold tracking-[-0.02em] text-[#FCFCFC]"
              >
                <Globe
                  className={`h-4 w-4 ${
                    !isSignedIn
                      ? 'text-[#F06078]'
                      : existingDoc
                      ? 'text-[#70d69c]'
                      : 'text-[#F06078]'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {!isSignedIn
                    ? 'Sign in to publish'
                    : existingDoc
                    ? 'Update on Darbe'
                    : 'Publish to Darbe'}
                </span>
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                  !isSignedIn
                    ? 'border-[#F06078]/30 bg-[#241219] text-[#f59aa9]'
                    : existingDoc
                    ? 'border-[#70d69c]/30 bg-[#15211a] text-[#70d69c]'
                    : 'border-white/[0.1] bg-white/[0.05] text-[#a4a4b4]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    !isSignedIn
                      ? 'bg-[#F06078]'
                      : existingDoc
                      ? 'bg-[#70d69c]'
                      : 'bg-[#7d7d8d]'
                  }`}
                  aria-hidden="true"
                />
                {!isSignedIn ? 'Sign in required' : existingDoc ? 'Live' : 'Draft'}
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] text-[#90909e]">
              {!isSignedIn
                ? 'Connect your Google account so listeners see who shared this playlist and you can manage or unpublish it.'
                : existingDoc
                ? 'Future songs, reorders, and edits you make to this playlist sync automatically to Darbe.'
                : 'Share a public copy on Darbe so other Vesper listeners can play and save it.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || unpublishing}
            aria-label="Close publish dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8e8e9c] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isSignedIn ? (
          <div className="space-y-4 px-5 py-5" data-testid="community-publish-signin-gate">
            {selectedPlaylist && (
              <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#181822]">
                  {previewCovers.length >= 2 && !selectedPlaylist.artwork.imageUrl ? (
                    <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                      {[0, 1, 2, 3].map((slot) => (
                        <ResilientCoverImg
                          key={`signin-prev-${slot}`}
                          src={previewCovers[slot % previewCovers.length]}
                          alt=""
                          decorative
                          targetPx={140}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="h-full w-full bg-[#1e1e29]" aria-hidden="true" />
                          }
                        />
                      ))}
                    </div>
                  ) : (
                    <Artwork
                      artwork={selectedPlaylist.artwork}
                      alt={selectedPlaylist.name}
                      sizeClass="h-14 w-14"
                      roundedClass="rounded-lg"
                      targetPx={140}
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[14px] font-bold text-[#FCFCFC]">
                    {selectedPlaylist.name}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-[#9898a6] tabular-nums">
                    {filterSummary.tracks.length}{' '}
                    {filterSummary.tracks.length === 1 ? 'track' : 'tracks'} ready to publish
                  </p>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-4">
              <p className="text-[13px] font-semibold text-[#FCFCFC]">
                Google Sign-In required
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#9292a2]">
                Sign in with Google to publish playlists to Darbe. Your profile name and avatar appear as the creator, and your email stays private.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={authBusy}
                className="inline-flex h-9.5 items-center rounded-full px-4 text-[12.5px] font-medium text-[#b4b4c2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="publish-signin-button"
                disabled={authBusy || !onSignIn}
                onClick={() => onSignIn?.()}
                className="vesper-crimson-glow inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-55 disabled:shadow-none whitespace-nowrap"
              >
                {authBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign in with Google</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 px-5 py-4">
            {playlists.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] px-4 py-6 text-center">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">No playlists yet</p>
                <p className="mt-1 text-[12.5px] text-[#8e8e9c]">
                  Create a playlist and add a few online tracks first, then publish it here.
                </p>
              </div>
            ) : (
            <>
              {!initialPlaylistId && (
                <div>
                  <label
                    htmlFor="community-playlist-select"
                    className="mb-1.5 block text-[12px] font-medium text-[#b4b4c2]"
                  >
                    Choose playlist
                  </label>
                  <select
                    id="community-playlist-select"
                    value={selectedId}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#17171f] px-3 text-[13px] text-[#FCFCFC] outline-none focus:border-[#F06078]"
                  >
                    {playlists.map((pl) => (
                      <option key={pl.id} value={pl.id} className="bg-[#17171f] text-[#FCFCFC]">
                        {pl.name} ({pl.trackIds.length} tracks)
                        {existingBySourceId[pl.id] ? ' — Published' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedPlaylist && (
                <div className="flex items-center gap-3.5 rounded-xl bg-white/[0.035] p-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[#181822]">
                    {previewCovers.length >= 2 && !selectedPlaylist.artwork.imageUrl ? (
                      <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                        {[0, 1, 2, 3].map((slot) => (
                          <ResilientCoverImg
                            key={`pub-prev-${slot}`}
                            src={previewCovers[slot % previewCovers.length]}
                            alt=""
                            decorative
                            targetPx={160}
                            className="h-full w-full object-cover"
                            fallback={
                              <div className="h-full w-full bg-[#1e1e29]" aria-hidden="true" />
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <Artwork
                        artwork={selectedPlaylist.artwork}
                        alt={selectedPlaylist.name}
                        sizeClass="h-16 w-16"
                        roundedClass="rounded-lg"
                        targetPx={160}
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[14px] font-bold text-[#FCFCFC]">
                      {name.trim() || selectedPlaylist.name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[#9898a6] tabular-nums">
                      <span className="truncate">
                        by {creatorName}
                      </span>
                      {isAppOwner && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#f0c05a]/40 bg-[#f0c05a]/14 px-1.5 py-px text-[10px] font-semibold text-[#f5d07a]">
                          <Crown className="h-2.5 w-2.5 fill-[#f0c05a]/25 text-[#f0c05a]" aria-hidden="true" />
                          <span>Official</span>
                        </span>
                      )}
                      <span>
                        · {filterSummary.tracks.length}{' '}
                        {filterSummary.tracks.length === 1 ? 'track' : 'tracks'} ready
                      </span>
                    </p>
                    {(filterSummary.skippedLocal > 0 ||
                      filterSummary.skippedUnplayable > 0 ||
                      filterSummary.truncatedCount > 0) && (
                      <p className="mt-1 text-[11.5px] leading-snug text-[#f2a6b3]">
                        {[
                          filterSummary.skippedLocal > 0
                            ? `${filterSummary.skippedLocal} local file${filterSummary.skippedLocal === 1 ? '' : 's'} skipped`
                            : '',
                          filterSummary.skippedUnplayable > 0
                            ? `${filterSummary.skippedUnplayable} unmatched skipped`
                            : '',
                          filterSummary.truncatedCount > 0
                            ? `capped at ${COMMUNITY_LIMITS.maxTracks} tracks`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="community-title-input"
                    className="block text-[12px] font-medium text-[#b4b4c2]"
                  >
                    Public title
                  </label>
                  <span className="text-[11px] text-[#7a7a8a] tabular-nums">
                    {name.length}/{COMMUNITY_LIMITS.nameMax}
                  </span>
                </div>
                <input
                  id="community-title-input"
                  type="text"
                  maxLength={COMMUNITY_LIMITS.nameMax}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Late night drive"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#17171f] px-3 text-[13px] text-[#FCFCFC] placeholder:text-[#666674] outline-none focus:border-[#F06078]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="community-desc-input"
                    className="block text-[12px] font-medium text-[#b4b4c2]"
                  >
                    Short description <span className="text-[#6e6e7c]">(optional)</span>
                  </label>
                  <span className="text-[11px] text-[#7a7a8a] tabular-nums">
                    {description.length}/{COMMUNITY_LIMITS.descriptionMax}
                  </span>
                </div>
                <textarea
                  id="community-desc-input"
                  rows={2}
                  maxLength={COMMUNITY_LIMITS.descriptionMax}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell listeners what mood this playlist brings."
                  className="w-full resize-none rounded-xl border border-white/[0.1] bg-[#17171f] px-3 py-2 text-[13px] text-[#FCFCFC] placeholder:text-[#666674] outline-none focus:border-[#F06078]"
                />
              </div>

              <div>
                <label
                  htmlFor="community-genre-select"
                  className="mb-1.5 block text-[12px] font-medium text-[#b4b4c2]"
                >
                  Vibe or genre <span className="text-[#6e6e7c]">(optional)</span>
                </label>
                <select
                  id="community-genre-select"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#17171f] px-3 text-[13px] text-[#FCFCFC] outline-none focus:border-[#F06078]"
                >
                  <option value="" className="bg-[#17171f] text-[#FCFCFC]">
                    No genre label
                  </option>
                  {COMMUNITY_GENRE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} className="bg-[#17171f] text-[#FCFCFC]">
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#F06078]/30 bg-[#241219] px-3 py-2 text-[12.5px] text-[#ffd4dc]"
                >
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {existingDoc ? (
                  <button
                    type="button"
                    disabled={submitting || unpublishing}
                    onClick={() => void handleUnpublish()}
                    className="inline-flex h-9.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-[#f28799] transition-colors hover:bg-[#F06078]/10 disabled:opacity-45 whitespace-nowrap"
                  >
                    {unpublishing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Unpublish</span>
                  </button>
                ) : (
                  <span className="text-[11.5px] text-[#787886]">
                    Your email is never shown.
                  </span>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting || unpublishing}
                    onClick={onClose}
                    className="inline-flex h-9.5 items-center rounded-full px-4 text-[12.5px] font-medium text-[#b4b4c2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || unpublishing || filterSummary.tracks.length === 0}
                    className="vesper-crimson-glow inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#D01840] px-5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45 disabled:shadow-none whitespace-nowrap"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Saving…</span>
                      </>
                    ) : (
                      <span>{existingDoc ? 'Update public copy' : 'Publish playlist'}</span>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
        )}
      </div>
    </div>
  );
}
