export type MobileBackAction =
  | 'close-fullscreen-lyrics'
  | 'close-mobile-sidebar'
  | 'close-party'
  | 'close-create-playlist'
  | 'close-import-modal'
  | 'close-add-local'
  | 'close-add-audio-url'
  | 'close-spotify-modal'
  | 'close-link-track'
  | 'close-delete-playlist'
  | 'close-share-playlist'
  | 'close-shared-playlist-preview'
  | 'close-share-track'
  | 'close-shared-track-preview'
  | 'close-clear-offline'
  | 'close-mini-player'
  | 'navigate-back'
  | 'allow-exit';

export interface MobileBackState {
  fullscreenLyricsOpen: boolean;
  mobileSidebarOpen: boolean;
  partyOpen: boolean;
  createPlaylistOpen: boolean;
  importModalOpen: boolean;
  addLocalOpen: boolean;
  addAudioUrlOpen: boolean;
  spotifyModalOpen: boolean;
  linkTrackOpen: boolean;
  deletePlaylistOpen: boolean;
  sharePlaylistOpen: boolean;
  sharedPlaylistPreviewOpen: boolean;
  shareTrackOpen: boolean;
  sharedTrackPreviewOpen: boolean;
  clearOfflineOpen: boolean;
  miniPlayerOpen: boolean;
  historyIndex: number;
}

/**
 * Computes the safest action when the user presses the Android hardware back button
 * or triggers an edge-back gesture. Always dismisses overlays/drawers before popping
 * navigation history, and returns `allow-exit` only at root Home with nothing open.
 */
export function resolveMobileBackAction(state: MobileBackState): MobileBackAction {
  if (state.fullscreenLyricsOpen) return 'close-fullscreen-lyrics';
  if (state.mobileSidebarOpen) return 'close-mobile-sidebar';
  if (state.partyOpen) return 'close-party';
  if (state.createPlaylistOpen) return 'close-create-playlist';
  if (state.importModalOpen) return 'close-import-modal';
  if (state.addLocalOpen) return 'close-add-local';
  if (state.addAudioUrlOpen) return 'close-add-audio-url';
  if (state.spotifyModalOpen) return 'close-spotify-modal';
  if (state.linkTrackOpen) return 'close-link-track';
  if (state.deletePlaylistOpen) return 'close-delete-playlist';
  if (state.sharePlaylistOpen) return 'close-share-playlist';
  if (state.sharedPlaylistPreviewOpen) return 'close-shared-playlist-preview';
  if (state.shareTrackOpen) return 'close-share-track';
  if (state.sharedTrackPreviewOpen) return 'close-shared-track-preview';
  if (state.clearOfflineOpen) return 'close-clear-offline';
  if (state.miniPlayerOpen) return 'close-mini-player';
  if (state.historyIndex > 0) return 'navigate-back';
  return 'allow-exit';
}
