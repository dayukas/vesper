# Vesper Handoff Notes

Last updated: 2026-12-22

## Architecture Summary

- **Web (Cloudflare Workers Assets)**: `https://vesper.ds-yukas.workers.dev`
  - Serves the static Vite SPA (`dist/` including `sw.js` and `manifest.webmanifest`).
  - **Important finding**: As of 2026-12-22, `https://vesper.ds-yukas.workers.dev/api/*` returns `HTTP 200 text/html` (`index.html` SPA fallback) — the Express `server.ts` backend is **not** deployed there yet.
- **Full-Stack Backend (`server.ts`)**:
  - Express + WebSocket (`/ws/party`) server providing server-keyed providers (YouTube Data API v3, Jamendo stream-only proxy, Spotify link metadata), CORS proxies (Deezer, HearThis.at, FMA, Phish.in, Openverse, ccMixter, Wikimedia, ListenBrainz, MusicBrainz, TheAudioDB, Internet Archive, LRCLIB, `/api/artwork/proxy`, `/api/audio/stream`, `/api/audio/download`), and playlist/track share storage.
  - Jamendo is strictly **stream-only** (excluded from offline download/cache in both client and server).
- **Windows Desktop App (`src-tauri/`)**:
  - Tauri v2 + Rust (`src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`) built via GitHub Actions (`.github/workflows/release-windows.yml`).
  - Includes `serde_json = "1"` + `extern crate serde_json;` for `tauri::generate_context!()`, Soundwave "V" `.ico`/PNG icons + transparent `tray-icon.png`, Desktop & Start Menu shortcuts (`src-tauri/windows/hooks.nsh`), close-to-system-tray with playback controls, and desktop-only signed auto-updates (`tauri-plugin-updater` + `tauri-plugin-process`).
  - Runs at origin `http://tauri.localhost` (Windows WebView2).

## Windows Desktop Issues Found & Fixed

1. **Relative `/api/*` and `/ws/party` calls hit `http://tauri.localhost`**
   - Added centralized `src/utils/apiBase.ts` (`getApiBaseUrl`, `resolveApiUrl`, `resolveWsUrl`, `isJsonApiResponse`, `setBackendApiAvailable`, `shouldPreferDirectKeylessApi`, `formatGoogleSignInError`).
   - Explicit `VITE_API_BASE_URL` wins on all platforms; inside Tauri desktop it defaults to `https://vesper.ds-yukas.workers.dev`; on web/PWA/Express dev it stays same-origin (`''`).
   - Wired all frontend `/api/*` fetches and `/ws/party` WebSocket URLs through `resolveApiUrl` / `resolveWsUrl` (`providerConfigService`, `deezerService`, `youtubeService`, `onlineStreamingService`, `theAudioDbService`, `musicBrainzService`, `internetArchiveService`, `openverseService`, `ccmixterService`, `listenBrainzService`, `wikimediaService`, `spotifyImportService`, `offlineCacheService`, `unifiedSearchService`, `partyClient`, `officialArtwork`, `artworkCandidates`, `labsMixer`, `offline`, and `App.tsx` share routes).
   - Guarded API responses with `isJsonApiResponse()` so static SPA `200 text/html` fallbacks never crash JSON parsing and immediately flip `backendApiAvailable = false`.

2. **Popular Artists fell back to initials (`TW`, `DP`, `SZ`) & covers failed in Tauri**
   - `fetchArtistPortrait()` (`src/utils/officialArtwork.ts`) and `theAudioDbService.fetchArtistProfile()` (`src/services/theAudioDbService.ts`) now skip doomed proxy calls when no JSON backend is available and fall back directly to CORS-enabled keyless APIs:
     - **TheAudioDB** public free tier (`https://www.theaudiodb.com/api/v1/json/123/search.php?s=...`, verified HTTP 200 + `access-control-allow-origin: *` returning `strArtistThumb` / `strArtistFanart`).
     - **iTunes Search API** (`https://itunes.apple.com/search?...`, verified HTTP 200 + `access-control-allow-origin: *`, upgraded to `600x600bb`).
   - `fetchOfficialCoverForTrack()` (`src/utils/officialArtwork.ts`) also gained direct keyless iTunes fallback.
   - `buildArtworkCandidateChain()` (`src/utils/artworkCandidates.ts`) now tries direct `https://` artwork URLs **before** `/api/artwork/proxy` whenever `shouldPreferDirectKeylessApi()` is true.

3. **Google Sign-In `auth/unauthorized-domain` from `tauri.localhost`**
   - `handleSignInWithGoogle()` in `src/App.tsx` now uses `formatGoogleSignInError()` to show an actionable message explaining that `tauri.localhost` needs to be added in Firebase Console.

4. **Desktop Share Links**
   - Share link creation in `src/App.tsx` now uses `getApiBaseUrl()` instead of `http://tauri.localhost` when running inside Tauri.

5. **Detached Always-on-Top Mini Player Window (Tauri v2 Windows)**
   - WebView2 does not support Document Picture-in-Picture, so the Mini Player previously stayed trapped inside the main app window as an overlay div.
   - Added native frameless `always_on_top` `miniplayer` window commands (`open_mini_player_window`, `close_mini_player_window`, `focus_main_window`, `set_mini_player_always_on_top`) in `src-tauri/src/lib.rs`, least-privilege `src-tauri/capabilities/miniplayer.json` + event permissions in `default.json`, and lightweight `?window=miniplayer` entry (`DetachedMiniPlayerWindow.tsx` routed from `src/main.tsx`).
   - Added live IPC sync (`desktopMiniPlayer.ts`, `desktopMiniPlayerService.ts`) with full state + lightweight time ticks, OS drag bar, 8-edge native resize handles, Always-on-Top Pin toggle, and Show Vesper button. Web/Cloudflare continues using the existing in-app floating Mini Player + Document PiP unchanged.

6. **System-Browser Google Sign-In Handoff (Tauri v2 Windows)**
   - Clicking **Sign in** in the Tauri desktop app now opens the user's **default system browser** instead of redirecting inside WebView2 (matching Spotify, Discord, and VS Code).
   - Added zero-dependency Rust loopback listener (`src-tauri/src/desktop_auth.rs`, registered in `src-tauri/src/lib.rs`) providing `start_desktop_google_auth` and `cancel_desktop_google_auth`.
     - Binds strictly to `127.0.0.1:0` (ephemeral OS-assigned port, single active session, 180s timeout, instant cancel, shuts down immediately after one valid handoff).
     - Opens strictly allowlisted bridge origins (`https://vesper.ds-yukas.workers.dev`, plus `http://localhost:3000` / `http://127.0.0.1:3000` for local `tauri dev`) via `rundll32 url.dll,FileProtocolHandler` (no `cmd.exe` shell parsing, `CREATE_NO_WINDOW`) / `open` / `xdg-open`.
     - Accepts **only `POST /auth/callback`** (plus strict `OPTIONS` preflight with `Access-Control-Allow-Private-Network: true`), validates `Origin` against the exact bridge origin, verifies the 256-bit CSRF `state` with constant-time comparison, rejects `GET` query-string tokens (`405`), bounds header/body sizes, emits `vesper://desktop-auth-callback` strictly to `"main"`, and calls `show_main_window` to focus Vesper.
   - Added lightweight web bridge (`src/components/DesktopAuthBridge.tsx` routed from `src/main.tsx` on `?desktopAuth=1` or pending redirect `sessionStorage`), pure helpers (`src/utils/desktopAuth.ts`), and IPC service (`src/services/desktopAuthService.ts`).
     - Immediately strips `?desktopAuth=1&port=...&state=...` from the browser URL bar via `history.replaceState`.
     - Completes Google Sign-In via `signInWithPopup` on `vesper.ds-yukas.workers.dev` (with `sessionStorage`-backed `signInWithRedirect` fallback if popups are blocked), extracts the Google OAuth credential (`GoogleAuthProvider.credentialFromResult`), and submits it via `POST` JSON `fetch` — with a top-level HTML `<form method="POST">` fallback if browser shields block cross-origin loopback fetches (keeping tokens completely out of URLs and browser history).
     - Exchanges the credential inside Tauri via `signInWithCredential(auth, GoogleAuthProvider.credential(...))` and ensures user root documents exist.
     - Normal web Google Sign-In on `vesper.ds-yukas.workers.dev` remains completely unchanged.
   - No new npm packages or Rust crates were added (`bun.lock` and `Cargo.toml` remain in sync).

7. **Duplicate Pause Buttons Across Playlists & Mixes**
   - Curated Home shelves (`MadeForShelf`, `TopMixesShelf`, `RecommendedStationsShelf`, `MoreLikeArtistShelfSection`), `handlePlayCuratedCard`, and the hero playlist spotlight previously checked `tracks.some((t) => t.id === currentTrackId)`, so playing a track shared by multiple mixes lit up **Pause** on every mix containing that song.
   - Added pure helper `isCollectionActivelyPlaying()` in `src/utils/recentPlaylists.ts` and wired exact `activeCollectionKey` matching across all Home discovery shelves, spotlight hero, and `handlePlayCuratedCard` (clicking Play on a different mix now switches cleanly instead of pausing).
   - Fixed `App.tsx` so opening/browsing another mix (`handleOpenCuratedMix` / `handleOpenRecentCollection`) passes `{ setActive: false }` without stealing the active indicator, playing outside a playlist/mix cleanly clears `activeCollectionKey`, playing a track inside a curated mix page records that mix as active, and clicking the active Recent tile toggles play/pause instead of restarting from track 0.

8. **Detached Desktop Mini Player "Crystal Clear" True Transparency (Tauri v2 Windows)**
   - Clicking **Crystal Clear** in the detached Windows mini player previously showed a solid `#070709` black box instead of matching the 100% see-through web mini player.
   - Five layers blocked transparency and are now aligned:
     1. `src-tauri/src/lib.rs`: added `.transparent(true)` and changed `.shadow(true)` → `.shadow(false)` on `open_mini_player_window` (Windows DWM native shadow renders dark backing/border artifacts on frameless transparent WebView2 windows), and defaulted `WEBVIEW2_DEFAULT_BACKGROUND_COLOR=0` on Windows before initializing Tauri to prevent black/white startup flashes.
     2. `src/main.tsx`: synchronously sets `document.documentElement.dataset.window = 'miniplayer'` before React renders (zero dark first-frame flash).
     3. `src/index.css`: forces `background: transparent !important; background-image: none !important;` on `html`, `body`, and `#root` when `data-window="miniplayer"` (covers both Matte Obsidian and Glassy themes).
     4. `src/components/DetachedMiniPlayerWindow.tsx`: changed wrapper from `bg-[#070709]` to `bg-transparent`.
     5. `src/components/MiniPlayer.tsx`: replaced the hardcoded opaque `nativeWindow` styles with the exact same `shellSurfaceStyle` + `rounded-2xl` used on the web mini player, added `textShadow` on empty/no-lyrics states for bright backgrounds, and softened Crystal Clear hover scrims plus adjusted the lyric mask fade while controls are visible so scrolling lyrics never clash with header/transport buttons.

9. **Desktop Full-Length YouTube Music Search & Stuck-Playback Fixes**
   - Clicking songs on the Windows desktop app previously got stuck on `0:30` previews (e.g., *Let It Happen — Tame Impala* showing `0:00 / 0:30`) because `https://vesper.ds-yukas.workers.dev/api/*` serves static HTML instead of the Express `server.ts` backend, so `/api/youtube/*` always returned non-JSON.
   - Added a **zero-dependency, quota-free, API-key-free** YouTube Music Innertube path for Tauri desktop:
     - `src-tauri/src/desktop_youtube.rs` (registered in `src-tauri/src/lib.rs`): `desktop_youtube_innertube_request(endpoint, body_json)` strictly allowlists 3 hardcoded endpoints (`music_search`, `web_search`, `music_next`), validates JSON (`<= 8 KB`), passes body over stdin (`--data-binary @-`) to `curl.exe` with `CREATE_NO_WINDOW`, `--max-time 8`, `--connect-timeout 4`, and caps responses at `4 MB` (`stderr` discarded to prevent pipe deadlock). No new Rust crates or `Cargo.lock` changes.
     - `src/utils/innertube.ts`: pure builders & parsers (`buildInnertubeMusicSearchBody` with `WEB_REMIX` + songs filter, `buildInnertubeWebSearchBody`, `buildInnertubeNextBody`, `parseInnertubeMusicSearchTracks`, `parseInnertubeWebSearchTracks`, `parseInnertubeNextTracks`, `parseMmSsDuration`, `upgradeInnertubeThumbUrl`).
     - `src/services/desktopYoutubeService.ts` & `src/services/youtubeService.ts`: skips doomed HTML `/api/*` round-trips when `isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()`, and falls back to desktop Innertube for search, trending, and similar tracks whenever `/api/youtube/*` fails or returns non-JSON.
   - Fixed negative cache locking & playback stalls/resets:
     - `src/services/fullTrackResolverService.ts`: added `MISS_CACHE_TTL_MS = 60_000` so missed full-track resolutions expire after 60s instead of locking a song at `0:30` for the entire session, and skips caching `null` when a provider throws.
     - `index.html`, `src/utils/miniPlayer.ts`, `src/services/youtubePlayerService.ts`: added `<meta name="referrer" content="strict-origin-when-cross-origin" />`, iframe `referrerpolicy="strict-origin-when-cross-origin"` + `allow="autoplay; encrypted-media; picture-in-picture"`, and omitted `origin` for `tauri:` / `tauri.localhost` in `buildYouTubePlayerVars` to prevent YouTube embed Error `150/152/153` in WebView2.
     - `src/components/YouTubeMiniDock.tsx`: fixed resume bug where toggling `isPlaying` `false -> true` restarted the video at `0:00` (now calls `resume()` for the active `videoId` and respects `getPendingStartSec()`), and forwards error codes to `App.tsx`.
     - `src/App.tsx`: added one-shot automatic fallback on recoverable YouTube errors (`-1, 2, 5, 100, 101, 150, 152, 153`) to switch to an alternate YouTube video ID, Audius, or Internet Archive stream while preserving position and artwork; wired `audioEngine` `fatal: true` errors to cleanly pause UI state.
     - `src/services/audioEngine.ts`: added `playAttemptToken` + stall watchdogs (`5.5s` CORS retry to `playWithoutCorsFallback`, `8.5s` fatal timeout on fallback audio), reloaded `<audio>` elements when `.error || readyState === 0`, suppressed harmless `AbortError`, and removed silent `.catch(() => {})` resume failures so playback never freezes pretending to play at `0:00`.

10. **Windows Tauri / WebView2-Specific Playback & Error 153 Fixes**
    - Because playback glitches and stuck `0:00` states occurred **only** inside WebView2 (`http://tauri.localhost`), not in normal browsers (`vesper.ds-yukas.workers.dev`), fixed five Tauri-specific causes:
      1. **WebView2 Autoplay Policy (`src-tauri/tauri.conf.json` & `src-tauri/src/lib.rs`)**: added `additionalBrowserArgs: "--autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"` on `"main"` (keeping Wry's default disabled features intact) and matched the exact same `.additional_browser_args(...)` on Windows when creating the `"miniplayer"` window so both windows safely share the same WebView2 environment/data directory without `HRESULT(0x8007139F)` or deadlocks.
      2. **Tauri v2 CSP Completeness (`src-tauri/tauri.conf.json`)**: added `https://www.youtube-nocookie.com` and `https://www.gstatic.com` to `script-src`, `asset: http://asset.localhost` to `img-src`, `tauri: http://tauri.localhost https://tauri.localhost asset: http://asset.localhost` to `media-src`, and explicit `ipc: http://ipc.localhost` to `connect-src` while keeping strict least-privilege rules (`object-src 'none'`, `form-action 'self'`, no wildcards or `'unsafe-eval'`). Kept default `http://tauri.localhost` (did NOT switch to `useHttpsScheme: true`, which would change the origin and wipe users' saved localStorage/IndexedDB libraries).
      3. **Pre-created YouTube IFrame Before Navigation (`src/utils/miniPlayer.ts`, `src/services/youtubePlayerService.ts`)**: previously `new YT.Player(container, ...)` navigated to `https://www.youtube.com/embed/...` *before* `onReady` could attach `referrerpolicy` or `allow`, causing Error `153` on the initial request in WebView2. Added pure `buildYouTubeEmbedUrl()` and pre-created the `<iframe>` with `referrerpolicy="strict-origin-when-cross-origin"` and `allow="autoplay; encrypted-media; picture-in-picture; fullscreen"` **before** setting `iframe.src` and attaching `YT.Player`.
      4. **YouTube Stall Watchdog & Error 153 Loop Guard (`src/components/YouTubeMiniDock.tsx`, `src/App.tsx`)**: exposed `getPlayerState()`, sends a `3.5s` gentle `resume()` kick if WebView2 leaves YouTube stuck in `UNSTARTED`/`BUFFERING`/`CUED`, fires recoverable stall code `-2` at `8.5s` if still stuck at start position, and caps repeated Error `153` YouTube retries so playback jumps straight to direct HTTPS streams (Audius / Internet Archive) instead of bouncing across failing embeds.
      5. **Desktop `AudioContext` Unlock & Silent WAV Bypass (`src/services/audioEngine.ts`)**: added global `pointerdown`/`keydown` `AudioContext.resume()` unlock listener, skipped the mobile silent-WAV `ensureKeepAliveSession()` loop inside Tauri desktop so it never competes with real audio focus, and normalized URL equality in `playWithoutCorsFallback()`.

11. **Professional Desktop Sign-In Portal & Waiting Modal (Fixes Stuck Spinner & Auto-Connect)**
    - Previously, clicking **Sign in** inside the Tauri desktop app disabled the button into a stuck spinning `↻ Sign in` indicator after the brief toast dismissed, had no way to re-open the browser or copy the sign-in link, and required a manual second click if browser privacy shields blocked background `fetch()` to `127.0.0.1`.
    - **Upgraded dedicated browser portal (`src/components/DesktopAuthBridge.tsx`)**: redesigned with Vesper's real brand mark, a 3-step live progress tracker (`Browser verified` → `Google sign-in` → `Connected`), a real matching **session code** (`XXXX · XXXX` derived from the 256-bit CSRF `state`), an official Google mark button, a `Close this tab` button on completion, and **automatic POST form fallback** (4.5s `AbortController` timeout on `fetch()`, then auto-submits the hidden `<form method="POST">` straight to `127.0.0.1:<port>/auth/callback` while keeping OAuth tokens strictly out of URLs and history).
    - **New desktop waiting modal (`src/components/DesktopAuthModal.tsx`, wired in `src/App.tsx`, `TopBar.tsx`)**: replaces the dead disabled spinner with a Spotify/Discord/VS Code-style waiting dialog featuring the matching session code, `tabular-nums` countdown, **Open browser**, **Copy link**, **Cancel sign-in**, and **Try again** recovery. Clicking **Waiting…** in `TopBar` reopens the dialog.
    - **Rust & service hardening (`src-tauri/src/desktop_auth.rs`, `src-tauri/src/lib.rs`, `src/services/desktopAuthService.ts`, `src/services/firebaseService.ts`, `src/utils/desktopAuth.ts`)**: stored `bridge_url` on `ActiveAuthSession`, added `reopen_desktop_google_auth` Tauri command, polished the form-fallback completion HTML page to match Vesper's Obsidian brand, added a client-side safety timeout so the flow can never hang, and made initial `ensureUserRootDocuments` non-blocking after `signInWithCredential` succeeds.
    - Normal web Google Sign-In on `vesper.ds-yukas.workers.dev` remains unchanged. No new npm packages or Rust crates were added.

12. **TopBar Cleanup & Redesigned Settings Workspace**
    - Moved the **Add local audio files** action out of `src/components/TopBar.tsx` (reducing header clutter right next to **Sign in**) into **Settings → Library & Storage** (`src/components/SettingsView.tsx`), wired via `onOpenAddLocal` in `src/App.tsx` (keeping Sidebar and Library shortcuts intact).
    - Rebuilt `src/components/SettingsView.tsx` into a cleaner, single-elevation, hairline-divided workspace:
      - Sticky left category navigation on desktop (`General`, `Library & Storage`, `Playback`, `Sources`, `Hidden & Blocked`) and horizontal scrollable tabs on mobile.
      - Live **Search settings…** filter that searches across all categories simultaneously with an empty-state clear button.
      - Removed nested bordered boxes and static status pills in favor of `.vesper-settings-card` containers (preserving Glassy theme compatibility), `divide-y divide-white/[0.06]` rows, `tabular-nums`, and crisp `#9696a4` secondary contrast.
      - Preserved all existing callbacks, accessibility attributes, `data-testid` hooks, `<PWAInstallButton />`, desktop-only tray/update sections, and `Waiting for browser…` sign-in recovery behavior.

13. **Enhanced Playlist Creator, Cover/Logo Studio & Cross-Playlist Track Picker**
    - Upgraded playlist creation, cover editing, and song management without adding npm/Rust dependencies or modifying `firestore.rules`.
    - Added pure logic module `src/utils/playlistBuilder.ts` (unit-tested in `src/utils/logic.test.ts`):
      - Curated cover presets (`PLAYLIST_COVER_PRESETS`), all 6 distinct geometric motifs (`PLAYLIST_MOTIF_OPTIONS`), emblem/logo marks (`PLAYLIST_LOGO_MARKS`), auto-initials derivation (`deriveAutoMonogram`), monogram sanitization (`sanitizePlaylistMonogram`), cover image URL validation (`validateCoverImageUrl`, `isCloudSyncableCoverUrl`), client-side square JPEG downscaling (`resizeCoverImageFile` capped at `180 KB` for safe local storage), recording-level deduplicating merges (`mergeUniqueTrackIds`), other-playlist + Liked Songs source summaries (`getOtherPlaylistSources`), smart artist/genre/BPM recommendations (`getSmartTrackSuggestions`), and draft stats (`computePlaylistDraftStats`).
      - Added `:pin` motif encoding (`encodeArtworkMotifForCloud` / `decodeArtworkMotifFromCloud`) wired into `src/utils/cloudSync.ts` and optional `useAutoCollage?: boolean` on `Playlist` (`src/types/music.ts`) so custom cover/logo presets stay displayed even after adding 2+ songs and sync across devices within Firestore's existing `artworkMotif` (`<= 24` chars) rule.
    - Upgraded `src/components/Artwork.tsx` to render distinct SVG patterns for all 6 motifs (`rings`, `waves`, `bars`, `prism`, `horizon`, `grid`) and up to 3-character/symbol monograms.
    - Created `src/components/PlaylistBuilderModal.tsx` supporting three modes:
      - `create`: Two-column desktop studio (Cover & Logo editor with **Style**, **Upload**, **Link**, and **Collage** tabs + live preview + Name/Description) alongside a 4-tab music picker (**Playlists** with one-click `"Add all"` or per-track picking from other playlists and Liked Songs, live online **Search** via `unifiedSearchService`, **Library** with `All`/`Liked`/`Offline` filters, and **Suggested** vibe/artist/BPM matches) plus a **Selected** review pane.
      - `edit`: Focused cover/logo + name/description editor for existing playlists (note: uploaded device photos stay local on-device, while Style presets and HTTPS links sync across signed-in devices).
      - `add-tracks`: Quick 4-tab song picker to drop online tracks or songs from other playlists into any existing playlist with duplicate skipping.
    - Upgraded `src/components/PlaylistView.tsx` and `src/App.tsx`:
      - Clickable `"Change cover"` hover/focus overlay on editable playlist covers, `"Edit cover & details"` in the overflow menu, `"Add songs"` button in the header action bar, and empty-playlist CTAs (`"Add songs"` and `"From other playlists"`).
      - Wired `handleCreatePlaylist`, `handleUpdatePlaylist`, and `handleAddTracksToPlaylist` to persist newly found online tracks into library state, preserve custom covers, and toast exact added/duplicate-skipped counts.

14. **Workspace & Window Auto-Save, Library Header Fix & Queue-Free Song Previews (Dec 22, 2026)**:
    - **Desktop Window State Persistence** (`src-tauri/src/lib.rs`, zero new Rust crates):
      - Saves and restores main desktop window `{ width, height, x, y, maximized, fullscreen }` to `app_config_dir()/window-state.json` using `serde_json::Value` + `std::fs`.
      - Ignores minimized states and preserves the last normal/half-screen size and coordinates when maximized or fullscreen; throttled writes on `Moved`/`Resized` plus forced flush on `CloseRequested`/`Destroyed`.
    - **Workspace Layout Auto-Save** (`src/utils/workspaceState.ts`, `src/App.tsx`):
      - Persists `rightPanelOpen`, `rightPanelTab` (`now_playing` / `lyrics` / `queue`), and last safe route (`home`, `explore`, `library`, valid `playlist`, `labs`, `settings`) under `vesper_workspace_state_v1` (while `vesper_sidebar_state_v1` continues persisting sidebar state).
      - Automatically validates restored playlist routes against loaded playlists and preserves the user's `rightPanelOpen` preference across narrow window resizes (restoring on return to `>= 1280px`).
    - **Clipped `+ Add Music` Menu Fix & Header Polish** (`src/components/LibraryView.tsx`):
      - Moved `overflow-hidden` inside a dedicated decorative backdrop layer and elevated header/menu stacking (`z-20` / `z-50`) so the `+ Add Music` dropdown is never clipped on Offline, Liked Songs, Recent, or Unmatched views.
      - Upgraded header cover badges to show cleanly on mobile as well, and added icon chips + short helper subtitles with `>= 44px` mobile tap heights in the dropdown menu.
    - **Enhanced Suggestions UI & Queue-Free Preview Player** (`src/utils/formatters.ts`, `src/utils/playlistBuilder.ts`, `src/index.css`, `src/components/PlaylistBuilderModal.tsx`, `src/components/PlaylistView.tsx`, `src/App.tsx`):
      - Extended `formatDisplayTitle` to strip trailing `- Official Lyric Video` and bare `VISUALIZER` upload noise while keeping meaningful tags like `(Remix)` / `(feat. ...)` and single-word titles intact.
      - Added `.vesper-thin-scroll` arrow-free dark scrollbar utility for modal song pickers.
      - Added `getSmartTrackSuggestionItems` returning per-track match reasons (`Same artist`, `Same genre`, `Similar tempo`, `Liked`, `Popular`) plus a `Refresh` control.
      - Added an isolated **queue-free preview player** across `Playlists`, `Search`, `Library`, and `Suggested` tabs: pauses active main playback via `onPauseMainPlayback` if playing without ever touching `queueIds` or `currentTrackId`, plays direct streams via an isolated `<audio>` element, resolves YouTube-only tracks to matching 30s official Deezer/iTunes previews with an inline YouTube `<iframe>` fallback (`referrerPolicy="strict-origin-when-cross-origin"`), and shows a compact `"Preview · Queue safe"` dock with seek/add/stop controls that cleans up on close.

## Manual Steps Required

1. **Rebuild Windows Installer (Required for Native Rust & `tauri.conf.json` Changes)**:
   - Run the Windows GitHub Actions workflow (`.github/workflows/release-windows.yml`) so the new `reopen_desktop_google_auth` & `desktop_youtube_innertube_request` commands, WebView2 `additionalBrowserArgs` (autoplay + matched `miniplayer` args), hardened CSP, and transparent mini player changes ship in the `.exe`/`.msi`.

2. **Firebase Authorized Domains & Redeploy Web Bridge**:
   - Redeploy `dist/` to `https://vesper.ds-yukas.workers.dev` so the new `?desktopAuth=1` bridge route and web playback fixes are live.
   - Confirm `vesper.ds-yukas.workers.dev` is in Firebase Console → Project `impressive-client-pg33w` (Firestore DB `ai-studio-vesper-2d3c1a6e-f843-4b74-8ac4-94f3a8400a4b`) → **Authentication** → **Settings** → **Authorized domains**.
   - With the system-browser handoff, `tauri.localhost` is **no longer required** for desktop Google Sign-In (it can still be left harmlessly if already added).

3. **Deploy `server.ts` if you want server-proxied features on desktop & web (Optional)**:
   - Right now `vesper.ds-yukas.workers.dev` only serves static SPA assets (HTML for `/api/*`).
   - Without a live `server.ts` backend, desktop gets full-length YouTube Music via `desktop_youtube.rs` plus direct keyless CORS APIs (**Audius**, **iTunes**, **TheAudioDB**, **Internet Archive**, **MusicBrainz**, **LRCLIB**).
   - To enable **YouTube Music on static web**, **Jamendo**, **Deezer proxy**, **Spotify link import**, **Listening Party WebSockets**, and **share links** on desktop/Cloudflare, deploy `server.ts` to a Node host (e.g., Railway/Render/Fly) with CORS allowing `http://tauri.localhost`, `https://tauri.localhost`, and `https://vesper.ds-yukas.workers.dev`, and set `VITE_API_BASE_URL` at build time (or in GitHub Actions build env).

4. **Signed Auto-Updates (Optional)**:
   - See `README.md` for generating a keypair and adding `TAURI_SIGNING_PRIVATE_KEY` (GitHub Secret) + `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

## Verification Commands

- Unit tests: `bunx tsx --test src/utils/logic.test.ts`
- Type check: `bun run lint` (`tsc --noEmit`)
- Web build (Cloudflare): `bun run build:web` (outputs `dist/sw.js` and `dist/manifest.webmanifest`)
- Desktop web bundle (Tauri): `TAURI_ENV_PLATFORM=windows bun run build:web` (no `dist/sw.js`)
- Lockfile check: `bun install --frozen-lockfile --dry-run` (`bun.lock` synced via `bun install` for Cloudflare; `.github/workflows/release-windows.yml` uses `bun install`)
- Note: `cargo`/`rustc` is not installed in this container, so Rust compilation of `src-tauri/src/desktop_auth.rs`, `src-tauri/src/desktop_youtube.rs`, and the transparent miniplayer changes in `src-tauri/src/lib.rs` runs in the Windows GitHub Actions workflow (`.github/workflows/release-windows.yml`).

## 15. Discovery, Vibe Anti-Drift & Cross-Mix Deduplication (2026-12-22)

- **Hard 9-minute song ceiling (`MAX_CURATED_TRACK_SEC = 540`)**: Added `isOverlongForVibe()` in `src/utils/officialArtwork.ts` and expanded `JUNK_TITLE_RE` to block 12m+ uploads, DJ sets, live sets, full albums, megamixes, continuous mixes, and radio shows across Home shelves, Daily Mixes, Stations, Top Mixes, `More like`, and vibe/continuation queues.
- **Stronger duplicate & mashup key normalization (`getCoreTrackKey`)**: Strips extended/club/dub/mashup/bootleg/tiktok/unclosed-parenthetical suffixes and `- Topic` / `VEVO` / `Official` artist labels so duplicate uploads like `Titanium x Please Me (` vs `Titanium x Please Me (Official Audio)` deduplicate cleanly.
- **Smarter "More like this vibe" (`src/utils/vibeQueue.ts`, `src/App.tsx`)**: Single-track `mode: 'vibe'` now anchors centroid and related-artist lookups strictly to the seed song (not unrelated playlist tracks), enables `strictVibe` to drop zero-affinity random songs whenever matching candidates exist, adds era-distance penalties (`>= 25 years`) and mashup penalties, and rebalances musical similarity above raw `source === 'youtube'` / `plays` bonuses.
- **Cross-playlist exposure budget (`src/utils/discoveryEngine.ts`)**: Added `prioritizeByExposure()` + `MAX_TRACK_MIX_APPEARANCES = 3` (max 2 within Daily Mixes, max 2 within Top Mixes, max 3 globally when fresh songs exist) so songs overlap naturally across 1–3 mixes instead of repeating across every playlist.
- **Clean shelf labels, era-matched station peers & distinct covers**: Filtered platform strings (`YouTube Music`, `Spotify`, `Deezer`, `Audius`, etc.) via `getCleanGenre()` and mood-channel names (`Deep House Chill`, `Release`, `Topic`, etc.) via `MOOD_CHANNEL_ARTIST_RE`; added era compatibility to `getPeersForArtist()` fallback; deduplicated `More like` shelf track cards & mix covers in both `discoveryEngine.ts` and `HomeView.tsx`; kept unique `mix.coverUrl` on Daily Mixes/Top Mixes in `DiscoveryShelves.tsx`; and bumped `MIX_CACHE_STORAGE_KEY` to `vesper_curated_mix_cache_v4` in `mixExpanderService.ts` while filtering overlong/junk cached entries on read.

## 16. AI-Slop Blocking, Source Trust Calibration & Desktop Vibe/Taste Engine (2026-12-22)

- **New pure quality gate (`src/utils/trackQuality.ts`)**: Added `isLikelyAiOrSlopTrack()`, `isSlopArtistName()`, `isLowTrustAlgorithmicTrack()`, `isCleanMusicTrack()`, `getTrackQualityScore()`, and `filterOutSlopAndJunk()`. Blocks explicit AI generators (Suno, Udio, Boomy, Riffusion, Mubert, AIVA, AI-generated/cover/voice/persona tags), SEO pipe/emoji spam (`Song 🎄 | Beautiful Carol | Channel`), promo tags (`FREE AUDIUS EXCLUSIVE`, `royalty free`, `no copyright`), ambient noise/sleep farms (`432hz`, `binaural`, `rain sounds`, `music for sleeping`), truncated meme mashups (`Titanium x Please Me (`), and generic distributor/mood-farm artist channels (`Release`, `Deep House Chill`, `TRUE CHAD`, `Gaelic Whispers`, `- Topic`). Uses strict word boundaries/compound phrases so legitimate songs (e.g. "Purple Rain", "Midnight") are unaffected.
- **Desktop YouTube Music & Innertube fixes (`src/utils/innertube.ts`, `src/services/youtubeService.ts`, `src/services/mixExpanderService.ts`)**:
  - Removed fake `genre: 'YouTube Music'` and `album: 'YouTube Music'` placeholders in `innertube.ts` so platform names never leak into `More like` mix titles (`Youtube Music Finds`), enforced `40s..540s` duration bounds on Music search, Web search, and `music_next` responses, and filtered slop at parse time.
  - Upgraded desktop `youtubeService.fetchTrendingMusic()` to resolve real current chart tracks via keyless iTunes RSS before matching them to desktop YouTube Music studio tracks (falling back to `billboard hot 100 official audio`).
  - Upgraded desktop `youtubeService.fetchSimilarTracks()` to resolve a seed video ID when missing and run listener-overlap `music_next` instead of searching noisy `"... mix"` strings.
  - Added desktop YouTube Music `music_next` related-artist fallback inside `mixExpanderService.fetchRelatedArtistsPreview()` so Windows desktop (without a backend `/api/deezer/*` proxy) gets real related artists & tracks for Stations, Daily Mixes, and Vibe queues.
  - Bumped `MIX_CACHE_STORAGE_KEY` to `vesper_curated_mix_cache_v5`, `STATION_RELATED_CACHE_KEY` to `vesper_station_related_v2`, and `onlineStreamingService` cache to `vesper_online_cache_v2` so previously polluted caches clear automatically.
- **Stopped unvetted Audius/Jamendo pollution (`src/App.tsx`, `src/services/onlineStreamingService.ts`)**:
  - Reordered `fetchTrendingWithFallback()` so verified global charts (Deezer / iTunes) always rank ahead of unvetted Audius/Jamendo trending when YouTube API is unavailable.
  - Filtered Audius trending/search results with `isCleanMusicTrack()` and engagement thresholds (`>= 1000` plays for trending, `>= 250` for search fallback).
  - Removed unconditional startup loading of 24 Audius + 16 Jamendo tracks and removed unconditional Audius injection from `fetchSimilarForAutoplay()` (now Audius is only used as a vetted last-resort fallback if official sources/YouTube Music return too few clean tracks).
- **Taste-poisoning prevention & smarter vibe ranking (`src/utils/taste.ts`, `src/utils/vibeQueue.ts`, `src/utils/discoveryEngine.ts`, `src/utils/playlistBuilder.ts`)**:
  - `buildTasteProfile()` ignores AI/slop/junk tracks in `boostTrack()` and slop names in `followedArtists`, adds clean preview fallback seeds when no full tracks exist yet, and replaces noisy `"mix"` discovery queries with `"top songs"` across `taste.ts`, `vibeQueue.ts`, and `discoveryEngine.ts`.
  - Replaced flat `audius === youtube === local` source bonuses with calibrated `getTrackQualityScore()` in both `scoreTrackForTaste()` and `evaluateCandidateForCentroid()` (preserving the exact consensus cap `Math.min(28, (consensusCount - 1) * 14)`).
  - Filtered AI slop, junk, and unvetted low-trust uploads out of `rerankWithMMRAndDiversity()`, `buildCuratedHomeShelves()`, `mergeAndDiversifyMixTracks()`, `More like` track cards, and Playlist Builder **Suggested** songs.

## 17. Spotify-Like Active Playlist / Random Playback Context Fix (2026-12-22)
- **Root causes fixed**:
  - Opening/viewing a playlist via `navigate({ view: 'playlist' })` in `src/App.tsx` previously called `recordCollection(...)` without `{ setActive: false }`, so browsing a playlist (e.g. `Deaduo`) while playing another song (e.g. `After Dark x Sweater Weather`) falsely marked that playlist as actively playing (`|||` + pink Pause) in Home **Recent**.
  - Starting `"More like <track>"` vibe/random radio (`handleMoreLikeThis`), advancing into autoplay/continuation tracks (`handleNext` queue continuation + offline/online/local autoplay fallbacks), playing a standalone/continuation track from the Queue or Detached Mini Player (`playTrack` `else` branch), switching tracks via a remote Party room, and calling `handleSmartShufflePlay` without a matching playlist never cleared `activeCollectionKey`.
  - Clicking Play on an empty or offline playlist/mix in Home **Recent** (`handlePlayRecentCollection` in `src/App.tsx` and `handlePlayMix` in `src/components/HomeView.tsx`) set `activeCollectionKey` before verifying playable tracks existed.
  - Existing sessions saved in `localStorage` could restore a stale `activeCollectionKey` even when the restored track or context label didn't belong to that playlist.
- **Changes**:
  - Added pure helpers in `src/utils/recentPlaylists.ts`: `isAutoplayOrVibeLabel()`, `shouldClearActiveCollectionForQueuePick()`, and `sanitizeRestoredActiveCollectionKey()`.
  - Added `clearActiveCollection()` in `src/App.tsx` and wired it across `playTrack`, `handleNext`, `handleMoreLikeThis`, `handleSmartShufflePlay`, remote Party track sync, and `handleClearRecentCollections`.
  - Changed `navigate({ view: 'playlist' })` to use `{ setActive: false }`, moved `recordCollection` / `onRecordRecentMix` inside playable-track guards in `handlePlayRecentCollection` and `HomeView.tsx`, and sanitized `restoredSession.activeCollectionKey` on hydration.
  - Added unit tests in `src/utils/logic.test.ts` covering vibe/autoplay label detection, queue-pick clearing rules, and stale session restore sanitization.

## 18. Tauri v2 Android APK Support (2026-12-23)
- **Non-breaking desktop & mobile separation (`src-tauri/`)**:
  - `src-tauri/Cargo.toml`: Moved desktop-only `tauri` features (`tray-icon`, `image-png`) and `tauri-plugin-process = "2"` into `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` alongside `tauri-plugin-updater = "2"`, keeping `tauri = { version = "2" }` and `serde_json = "1"` universal.
  - `src-tauri/src/lib.rs`: Moved `.plugin(tauri_plugin_process::init())` inside `#[cfg(desktop)]` so Android compiles cleanly without desktop-only tray, miniplayer, updater, loopback auth, or `curl.exe` Innertube code.
  - `src-tauri/capabilities/`: Scoped `default.json` and `miniplayer.json` with `"platforms": ["linux", "macOS", "windows"]`, and added least-privilege `mobile.json` (`"platforms": ["android", "iOS"]`, `"core:default"`, `"core:event:allow-emit"`, `"core:event:allow-listen"`).
  - `src-tauri/tauri.android.conf.json`: Android-only override setting `bundle.android.minSdkVersion: 24` without modifying `src-tauri/tauri.conf.json` or its `plugins.updater.pubkey`.
- **Frontend mobile runtime & back-button safety**:
  - `src/utils/desktopUpdater.ts`: Added `isTauriRuntime()` and `isTauriAndroidRuntime()`; updated `isTauriDesktopRuntime()` to return `false` on Android/iOS user agents so Android never calls desktop-only Rust commands (tray, updater, detached miniplayer, loopback auth, or `desktop_youtube`).
  - `src/utils/apiBase.ts`: Switched default runtime check to `isTauriRuntime()` so Android Tauri also resolves `/api/*` & `/ws/party` to `https://vesper.ds-yukas.workers.dev` and falls back directly to keyless CORS APIs (**TheAudioDB**, **iTunes**, **Audius**, **Internet Archive**, **MusicBrainz**, **LRCLIB**).
  - `src/utils/mobileBack.ts` + `src/App.tsx`: Added pure `resolveMobileBackAction()` and Android-only `popstate` guard listener (with re-arming tick for nested overlays) so hardware Back / edge-swipe closes fullscreen lyrics, drawers, modals, and pops navigation history cleanly before exiting at root Home. Web/Cloudflare and desktop behavior are unchanged.
- **GitHub Actions Android workflow (`.github/workflows/release-android.yml`)**:
  - Runs on `ubuntu-latest` with its own concurrency group (`android-apk-${{ github.ref }}`) so it never collides with `.github/workflows/release-windows.yml`.
  - Initializes the Android project in CI (`TAURI_ENV_PLATFORM=android bun run tauri android init --ci`), installs `platform-tools`, `build-tools;35.0.0`, `platforms;android-35`, and NDK `27.2.12479018` (`NDK_HOME`), applies the full-bleed Soundwave "V" icon (`public/pwa-maskable-512x512.png`) with obsidian `#070709` adaptive background, sets `app_name` to `Vesper`, and ensures `android.permission.INTERNET`.
  - Builds universal `arm64-v8a` + `armeabi-v7a` APK as `Vesper.apk` (default: directly installable **debug-signed** APK requiring zero secrets; `workflow_dispatch` also supports `unsigned`).
  - When all 4 optional GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) are configured, builds a release APK, 16KB-page `zipalign`s it, and signs it via `apksigner` using env-var passwords (no keystore committed to the repo).
  - Uploads `Vesper.apk` as an Artifact and attaches `Vesper.apk` to the GitHub Release on `v*` tag pushes or when `create_release: true` (`softprops/action-gh-release@v2` appends without deleting Windows `.exe`/`.msi`/`latest.json`).
- **Manual steps to build & distribute `Vesper.apk`**:
  1. Push/sync these changes to `dayukas/vesper`.
  2. Go to **GitHub → Actions → Build Android APK (Tauri v2) → Run workflow** (leave `build_type: debug` to get an installable APK immediately; optionally check `create_release` and set `release_tag`, e.g. `v0.1.5`, or push a `v*` tag to build Windows + Android together).
  3. *(Optional release signing)* Generate a `.jks` keystore locally (`keytool -genkeypair ...`), base64-encode it without newlines, and add GitHub Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. Never commit the keystore to git.
  4. *(Android Google Sign-In)* Ensure `localhost` and `tauri.localhost` are listed under **Firebase Console → Authentication → Settings → Authorized domains** if using in-WebView Google Sign-In on Android.

## 19. Desktop-Only Discord Rich Presence (2026-12-23)
- **Strictly desktop-only Rust crate & worker (`src-tauri/`)**:
  - `src-tauri/Cargo.toml`: Added `discord-rich-presence = "1.1"` strictly under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` so Android and Cloudflare web builds are completely unaffected.
  - `src-tauri/src/discord_rpc.rs` (compiled strictly via `#[cfg(desktop)] mod discord_rpc;` in `src-tauri/src/lib.rs`):
    - Connects to Discord Application ID `1585377115266617348` via a dedicated background thread (`vesper-discord-rpc`) using `DiscordIpcClient::new(DISCORD_APP_ID)` (v1.1 returns `Self` directly) — zero blocking on the UI thread.
    - Note: `discord-rich-presence = "1.1"` does not expose a Rust `ActivityType::Listening` enum on `Activity`, so frames are sent cleanly via `DiscordIpc::send(payload, 1)` + `client.recv().is_ok()` (drains ACK frames and detects broken Windows named pipes immediately) with exact Discord IPC `"type": 2` (`Listening`) and `"status_display_type"` (`2` = track title while playing, `0` = `"Listening to Vesper"` when paused/idle).
    - **Track playing**: `details` = track title, `state` = `artist · album` (skips `"Single"`, `"Unknown Album"`, or albums duplicating the title), live Unix-second `{ start, end }` progress bar timestamps (or `{ start }` only when duration is unavailable), `assets.large_image` = safe HTTPS cover URL with `assets.small_image: "vesper_logo"` badge (`"Vesper"`), falling back to `large_image: "vesper_logo"` when artwork is missing/invalid/local.
    - **Track paused**: Clears both `start` and `end` timestamps (omits `timestamps` completely so the bar stops cleanly), appends `(Paused)` to `state`, sets `small_text: "Paused"` on live artwork, and switches `status_display_type` back to `0` (`"Listening to Vesper"`).
    - **Idle (nothing playing)**: Switches cleanly to `details: "Listening to Vesper"`, `state: "Browsing library"`, `large_image: "vesper_logo"`, no timestamps.
    - **Clickable buttons (max 2, strict HTTPS origin validation, `v0.1.7`)**:
      - `Play Track` → `https://vesper.ds-yukas.workers.dev/?q=<encoded title artist>&autoplay=1` (shown when a track is active and passes `sanitize_button_url()`).
      - `Listen Along` → active Listening Party room (`https://vesper.ds-yukas.workers.dev/?party=<CODE>`) when hosting/in a party; otherwise automatically falls back to a Spotify-style synced track link anchored to the listener's constant start epoch second while playing (`&at=<unixStart>&listen=1` — zero per-second IPC spam!) or paused position (`&t=<posSec>&listen=1`).
      - `Explore Music` → `https://vesper.ds-yukas.workers.dev` when idle with no active party.
      - Both Rust (`src-tauri/src/discord_rpc.rs`) and TypeScript (`src/utils/desktopShell.ts`) enforce Discord's limits: max 2 buttons, labels `<= 32` chars, HTTPS-only URLs `<= 512` chars with no whitespace/control chars, restricted strictly to `https://vesper.ds-yukas.workers.dev` (rejects `tauri.localhost`, `localhost`, `127.0.0.1`, and external origins).
    - **Rate-limit & resilience**: Starts disabled until the frontend sends the persisted preference (default **ON**), dedupes identical frames via `PresenceFingerprint` (including `track_url`/`party_url`/`paused_pos_sec` and ignoring `< 3s` drift), enforces a `800ms` minimum update interval on-thread, silently retries every `15s` when Discord isn't running, and clears activity + closes the pipe immediately on toggle OFF, tray **Quit**, or main window destruction.
    - **Rust compile fixes (`2026-12-23`)**: Fixed `E0004` on `match (payload.is_playing, artist.as_deref(), meaningful_album)` by explicitly handling `(false, Some(a), Some(_)) | (false, Some(a), None)` when the `if` length guard fails, and fixed `E0382` by computing `let has_track = title.is_some();` before `if let Some(track_title) = title` moves `title`.
- **Desktop Settings toggle, one-click synced `?q=` / `?at=` / `?t=` deep links & drift-throttled sync**:
  - `src/utils/desktopShell.ts`: Added `vesper_desktop_discord_rpc_v1` preference helpers (`DEFAULT_DISCORD_RPC_ENABLED = true`), `sanitizeDiscordArtworkUrl()`, `sanitizeDiscordButtonUrl()`, `buildDiscordTrackUrl()`, `buildDiscordPartyUrl()`, `buildDiscordPresenceKey()`, `parseDiscordDeepLink()`, `computeDiscordDeepLinkSeekSec()`, `formatSyncTimestamp()`, and `shouldPushDiscordPresenceUpdate()` (including paused-seek `>= 3s` refresh).
  - `src/services/desktopShellService.ts`: Added `syncDiscordRpcEnabled()` and `syncDiscordRpcPresence()` (including `trackUrl`/`partyUrl`) strictly guarded by `isTauriDesktopRuntime()`.
  - `src/components/SettingsView.tsx` & `src/App.tsx`: Added **"Show activity on Discord"** toggle inside the desktop-only **Desktop Behavior** card (default **ON**), wired live track + Listening Party room sync (`currentTrack?.artwork?.imageUrl`, `partyRoom?.code`) without touching web or Android behavior, added optional `initialPositionSec` to `playTrack()`, and upgraded startup deep-link handling in `src/App.tsx` to resolve **Play Track** and **Listen Along** links cleanly onto the best playable search match synced to the listener's current timestamp (restarting cleanly at `0:00` if the song ended, stripping query params via `replaceState`, and keeping search results visible if autoplay is blocked).
- **Manual steps**:
  1. Upload Vesper's Soundwave "V" PNG in **Discord Developer Portal → App `1585377115266617348` → Rich Presence → Art Assets** with the exact key **`vesper_logo`** (used for the idle card, missing-cover fallback, and corner badge).
  2. **Sync/push these changes (`v0.1.7`) to `main` on `dayukas/vesper`** (via AI Studio's GitHub panel — this container has no `.git` repo or GitHub credentials), then rerun `.github/workflows/release-windows.yml`. *(Note: `cargo` is not installed in this container, so Rust compilation runs in GitHub Actions.)*
  3. *(Testing buttons)* Discord intentionally disables clicking Rich Presence buttons on your **own** profile preview — ask a friend or use a second Discord account to verify clicking **Play Track**, **Listen Along**, and **Explore Music**.

## 20. Desktop Single-Instance Protection (2026-12-23)
- `src-tauri/Cargo.toml`: Added `tauri-plugin-single-instance = "2"` strictly under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` so Android and Cloudflare web builds stay unaffected.
- `src-tauri/src/lib.rs`: Registered `tauri_plugin_single_instance::init(|app, _args, _cwd| { show_main_window(app); })` as the **very first plugin** inside `#[cfg(desktop)]`. Opening Vesper again (desktop icon, Start menu, or taskbar shortcut) now closes the second launch immediately and unminimizes, restores from the system tray, and focuses the existing main window instead of creating a duplicate instance.
- No capability/permission edits needed (`tauri-plugin-single-instance` exposes no frontend IPC commands).
- Push to `main` on `dayukas/vesper` via AI Studio's GitHub panel and rerun `.github/workflows/release-windows.yml` to compile and ship the updated installer.

## 21. Enhanced Discord Rich Presence, Custom Profile & Collaborative Playlists (2026-12-23)
- **Enhanced Discord Rich Presence (desktop-only `src-tauri/src/discord_rpc.rs`, `src/utils/desktopShell.ts`, `src/services/desktopShellService.ts`)**:
  - Added clickable `details_url` (track link with `autoplay=1`), `state_url` (primary artist search link), `assets.large_url` (track link), and `assets.small_url` (`https://vesper.ds-yukas.workers.dev`).
  - Added live Listening Party counter (`party: { id, size: [cur, max] }`) whenever hosting/in a party room.
  - Added listener `@username` / handle in `small_text` (and idle state) when signed in.
  - Added a **Discord member-list status** selector (`Track` | `Artist` | `Vesper`) under Desktop Settings → Desktop Behavior (persisted in `vesper_desktop_discord_display_mode_v1`, mapped to `status_display_type` `2` / `1` / `0` while playing and `0` when paused/idle).
- **Custom Profile Icon & Username (`src/utils/userProfile.ts`, `src/components/UserAvatar.tsx`, `src/components/ProfileEditModal.tsx`, `src/services/firebaseService.ts`, `src/utils/cloudSync.ts`)**:
  - Choose from 10 curated vector avatar presets (`avatar:<id>`), enter a custom HTTPS image URL, or reset to your Google photo.
  - Edit Display Name (`1..80` chars) and `@username` (`^[a-z0-9_.]{3,24}$`).
  - Saved locally (`vesper_user_profile_override_v1`) and in `/users/{uid}`; `ensureUserRootDocuments()` now preserves customized fields instead of overwriting them with Google Auth defaults on sign-in.
  - Rendered everywhere via `UserAvatar` (TopBar, Settings Account card, Collaborative Playlist headers, members, and track attribution).
- **Spotify-Style Collaborative Playlists (`src/utils/collabPlaylist.ts`, `src/services/collabPlaylistService.ts`, `src/components/CollabPlaylistModal.tsx`, `src/components/PlaylistView.tsx`, `src/components/TrackTable.tsx`, `src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Click **Collaborate** on any personal playlist to create a live Firestore-synced shared playlist with an expiring 7-day invite link (`/?collab=<CODE>`).
  - Manage collaborators modal: copy invite link, pause/enable invites, regenerate code (revoking the old code), view overlapping avatars, remove collaborators (owner) or leave (collaborator), and delete shared playlist (owner).
  - Real-time `onSnapshot` sync for playlists, members, and tracks with per-track **"Added by @username"** avatar attribution.
  - Opening `/?collab=<CODE>` displays a non-PII invite preview modal (`allow get` only; `allow list: if false`) with one-click **Join Playlist** (or Sign in prompt for guests).
- **Firestore Schema & Hardened Security Rules**:
  - Updated `firebase-blueprint.json` and `firestore.rules` (Eight Pillars compliant, ESLint exits 0 with zero warnings/errors) covering optional `username`, `isSafeAvatarUrl`, `/collabPlaylists/{collabId}`, `/members`, `/tracks`, and `/collabInvites/{inviteCode}`.
- **Manual steps**:
  1. **Deploy `firestore.rules`**: Automatic deploy from this container returned `The caller does not have permission`. Deploy `firestore.rules` to your Firebase project via `firebase deploy --only firestore:rules` or paste the contents into **Firebase Console → Firestore Database → Rules → Publish**. Please review the generated rules before sharing broadly.
  2. **Push to `main` on `dayukas/vesper`** via AI Studio's GitHub panel and rerun `.github/workflows/release-windows.yml` to compile the enhanced Rust Discord Rich Presence fields into the Windows installer.

## 22. Hide/Restore Playback Fix, Collaborative Playlist Hardening & Profile Menu (2026-12-23)
- **Hide & Restore Playback Sync (`src/App.tsx`, `src/components/HomeView.tsx`, `src/components/SettingsView.tsx`, `src/utils/discoveryEngine.ts`, `src/utils/playbackTools.ts`)**:
  - Fixed stale-closure bug where `playTrack` kept reading an outdated `isHiddenTrack` after restoring a song or artist in **Settings → Hidden & Blocked**, causing Home clicks to still toast `"This song or artist is hidden — restore it in Settings"`.
  - Added pure helpers `unblockTrackEntries()` and `unblockArtistEntries()` (matching normalized duplicate titles and artist variants consistently with `isArtistBlocked`), synchronous `localStorage` persistence on restore/clear, actionable `"Open Settings"` toast shortcut directly to the Privacy/Hidden section (`requestedSection`), and consistent `blockedTrackKeys` filtering across Home shelves and discovery mixes.
- **Collaborative Playlists Bugfixes & Enhancements (`src/App.tsx`, `src/components/PlaylistView.tsx`, `src/components/TrackTable.tsx`, `src/components/Sidebar.tsx`, `src/components/PlaylistBuilderModal.tsx`, `src/components/CollabPlaylistModal.tsx`, `src/components/Modals.tsx`, `src/services/collabPlaylistService.ts`, `src/utils/collabPlaylist.ts`)**:
  - Fixed delete vs. leave permission & dialog modes (`'delete-local' | 'delete-collab' | 'leave-collab'`) across PlaylistView, Sidebar, and `DeletePlaylistModal`.
  - Gated cover/details editing to playlist owners with Firestore `updateCollabPlaylistDetails` sync, wired cloud track reordering via `buildCollabReorderUpdates` + `reorderCollabTracks`, and enforced per-track removal checks (`canMemberRemoveCollabTrack` — owner or contributor) on both desktop hover actions and mobile overflow menus.
  - Removed duplicate local playlists cleanly when converting a playlist to collaborative, wired `combinedPlaylistsRef` across navigation/search/playback/party/modals, warmed collaborative track counts on startup via `fetchCollabTracksSnapshot`, added `getCoreTrackKey` deduplication on collaborative adds, and added a `"Make collaborative"` creation switch plus an in-app **Join shared playlist** (`CollabJoinByCodeModal`) modal and invite code chip.
- **Profile Menu & Handle Polish (`src/components/TopBar.tsx`, `src/components/ProfileEditModal.tsx`, `src/App.tsx`)**:
  - Upgraded the signed-in TopBar avatar chip into a clean dropdown menu (**Edit profile & icon**, **Account & Settings**, **Sign out**), added a **"Use initials"** reset option alongside preset icons and custom HTTPS URLs, and wired `@username` fallback for the Home greeting and Listening Party host name.
- **Verification**:
  - Passed all 169 unit tests (`bunx tsx --test src/utils/logic.test.ts`), `tsc --noEmit`, Cloudflare Web build, `TAURI_ENV_PLATFORM=windows bun run build:web` (no `dist/sw.js`), `TAURI_ENV_PLATFORM=android bun run build:web` (no `dist/sw.js`), and live headless Chromium verification of Join Shared Playlist validation and Hide → Settings Restore → Home Play recovery.
  - *(Note: `cargo` is not installed and `firestore.rules` deploy requires project owner permissions outside this container; `src-tauri/` and `firestore.rules` were left untouched.)*

## 23. Desktop Spotify Link Import Fix & Spotify-Style Profile Menu (2026-12-23)
- **Desktop Spotify Link Import (`src-tauri/src/desktop_spotify.rs`, `src-tauri/src/lib.rs`, `src/utils/spotifyEmbed.ts`, `src/services/desktopSpotifyService.ts`, `src/services/spotifyImportService.ts`)**:
  - Previously, pasting a Spotify URL in the Windows desktop app failed with `"Could not reach the Spotify metadata endpoint. Try again or use Exportify CSV."` because `https://vesper.ds-yukas.workers.dev/api/*` serves static HTML instead of the Express `server.ts` backend.
  - Added a **zero-dependency, metadata-only** Rust command `desktop_spotify_public_fetch(resource, target)` compiled strictly under `#[cfg(desktop)]` (mirroring `desktop_youtube.rs`):
    - Strictly allowlists `https://open.spotify.com/embed/{kind}/{id}`, `https://open.spotify.com/oembed?url=...`, and `spotify.link` / `spoti.fi` short-link redirect resolution (max 3 hops, strictly validating HTTPS Spotify hosts on every hop).
    - Runs `curl.exe` with `CREATE_NO_WINDOW`, `--proto =https`, `--compressed`, strict timeouts, `3 MB` response cap, and discarded stderr; returns HTTP status so `404` (private/removed) and `429` (rate limit) surface clearly.
  - Added pure parser `src/utils/spotifyEmbed.ts` (unit-tested in `src/utils/logic.test.ts`) mirroring `server.ts` 1:1 (extracts `__NEXT_DATA__` entity metadata with oEmbed fallback, explicitly omits `audioPreview` / `preview_url`).
  - Wired `src/services/spotifyImportService.ts` to use `fetchDesktopSpotifyMetadata()` directly when `isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()`, and as a fallback if `/api/spotify/metadata` returns static HTML or fails on desktop. Web/Cloudflare and Android remain unchanged. No new npm packages or Rust crates were added.
- **Spotify-Style Profile Menu & Clean Sidebar (`src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Upgraded the top-right **Profile** avatar button into a Spotify-style circular button and dropdown menu (available for both signed-in users and guests) containing **Profile** / **Sign in with Google**, **Import by link**, **Import CSV**, **Settings**, and **Log out**.
  - On desktop guests, kept the sleek **Sign in** button alongside the circular Profile icon (`sm:`+); on mobile, guests open Sign in right inside the Profile menu so the top bar stays uncrowded.
  - Removed **Settings**, **Paste Link**, and **Import CSV** from the bottom bar of `Sidebar.tsx` (and cleaned up unused props/handlers in `src/App.tsx`), leaving a clean Spotify-style sidebar dedicated to navigation and Your Library.
- **Manual step**: Push/sync to `main` on `dayukas/vesper` and rerun `.github/workflows/release-windows.yml` so the new `desktop_spotify_public_fetch` Rust command ships in the Windows installer.

## 24. Smart Autoplay / Track Radio (Scene-Aware Continuation) (2026-12-23)
- **Root causes found & verified live (e.g., Stormy — *KILOWAT*)**:
  1. **Desktop YouTube Music `music_next` returned 0 radio tracks**: `buildInnertubeNextBody()` in `src/utils/innertube.ts` omitted `playlistId: "RDAMVM" + videoId`. Verified live: without `RDAMVM`, Innertube `/next` returned only the seed track (`COUNT=2`); with `RDAMVM`, it returned **50 exact Moroccan rap radio tracks** (*Stormy, Shaw, ElGrandeToto, Tagne, Draganov, Dizzy DROS*).
  2. **Search clicks poisoned the queue**: Clicking a single song in `SearchView.tsx` passed the entire `visibleTracks` search list as `contextTracks`, queuing unrelated search hits ahead of Track Radio and polluting the taste centroid.
  3. **Desktop lacked Deezer related-artist & radio endpoints**: On Tauri desktop (static SPA fallback on `vesper.ds-yukas.workers.dev/api/*`), `deezerService.fetchRelatedMix()` returned empty arrays instead of Deezer's keyless `/related` & `/radio` endpoints.
  4. **Single-track & homonym bugs in `App.tsx`**: `playTrack()` without `contextTracks` did not reset stale playlist contexts, `handleNext()` hardcoded `mode: 'continuation'` instead of `'vibe'` for single-track seeds, and `fetchRelatedArtistsPreview()` did not pass `trackTitle` to disambiguate homonyms (e.g., Moroccan rapper *Stormy* vs unrelated artists).
- **Changes**:
  - `src/utils/innertube.ts`: Added `playlistId: "RDAMVM<videoId>"` (+ `racyCheckOk`/`contentCheckOk`) to `buildInnertubeNextBody()` and parsed optional 4-digit release years from YouTube Music metadata runs into `Track.year`.
  - `src-tauri/src/desktop_deezer.rs` + `src-tauri/src/lib.rs` (**zero new Rust crates**): Added strictly allowlisted `desktop_deezer_public_get` command (`search_artist`, `search_track`, `artist_related`, `artist_radio`, `artist_top` on `https://api.deezer.com` only, numeric ID validation, query encoding, `CREATE_NO_WINDOW`, `--proto =https`, `--max-redirs 0`, 6s timeout, 2 MB cap).
  - `src/utils/deezerPublic.ts` + `src/services/desktopDeezerService.ts` + `src/services/deezerService.ts` + `src/services/mixExpanderService.ts`: Pure homonym-safe Deezer artist ID resolution (verifying `trackTitle` when provided), related-artist parsing, and radio/top interleaving across Web and Desktop.
  - `server.ts`: Raised `/api/youtube/similar` max `limit` to `35`; upgraded `/api/deezer/related` with optional `?title=` homonym verification and keyless `/artist/{id}/radio?limit=15` interleaving.
  - `src/components/SearchView.tsx`: Single-song clicks (Top Result track card, All tab Songs row, Songs tab rows) now launch clean Track Radio (`onPlayTrack(track, [track], '')`), while **Play all**, **Shuffle**, Artist cards, and **Global Top Hits** keep intentional multi-track contexts.
  - `src/utils/vibeQueue.ts`: `rerankWithMMRAndDiversity()` now prefers full-length on-vibe streams over 30s previews whenever at least `min(maxCount, 6)` full on-vibe tracks exist.
  - `src/App.tsx`: Added `manualQueueTrackIdsRef` so explicit `Play Next` items always stay ahead of Autoplay continuation; reset stale playlist context on standalone song launches; passed seed `trackTitle` into `fetchRelatedArtistsPreview`; raised `youtubeService.fetchSimilarTracks` limit to `30`; skipped noisy fallback search queries in `'vibe'` mode when listener-overlap radio already supplied enough full tracks; fixed `handleNext()` to use `'vibe'` mode for single-track seeds; anchored single-track queue divider label to `"Similar to <seed title>"`; and enforced strict vibe-matched local fallback before generic catalog tracks.
- **Note**: ListenBrainz/MusicBrainz were tested live during research and found rate-limited/busy (`"currently busy"`), so **YouTube Music `RDAMVM` + Deezer `/related` & `/radio`** serve as the primary fast, keyless, scene-accurate similarity engines.
- **Manual step**: Push/sync to `main` on `dayukas/vesper` and rerun `.github/workflows/release-windows.yml` so both `desktop_deezer_public_get` and `desktop_spotify_public_fetch` ship in the Windows installer.

## 25. Pre-Publish Recheck Fixes (2026-12-23)
- **Fixed Windows CI Rust compile blocker in `src-tauri/src/desktop_spotify.rs` + `src/services/desktopSpotifyService.ts`**: Removed `#[derive(serde::Serialize)]` (`serde` is not a direct dependency in `src-tauri/Cargo.toml`; only `tauri` and `serde_json` are). `desktop_spotify_public_fetch` now returns a `serde_json::json!({ "status", "body" }).to_string()` string parsed safely on the client, and oversized `curl` responses are killed immediately before `wait()`. Zero `Cargo.toml` / `Cargo.lock` changes.
- **Fixed station-related cache key mismatch in `src/services/mixExpanderService.ts`**: Added `buildStationRelatedCacheKey(artist, trackTitle)` so `getCachedStationRelated()` and `fetchRelatedArtistsPreview()` read and write the exact same `trackTitle`-scoped key (`artist::title`) instead of stripping `::` on lookup.
- **Fixed desktop Spotify fallback for non-JSON HTTP errors in `src/services/spotifyImportService.ts`**: On Tauri desktop, any non-JSON response (including static HTML `404`/`405`) now falls back to `desktop_spotify_public_fetch` instead of surfacing a false "private or removed" error.

## 26. Mini Community Public Playlists (2026-12-23)
- **Data Model & Hardened Firestore Rules (`firebase-blueprint.json`, `firestore.rules`, `security_spec.md`)**:
  - Added `/publicPlaylists/{publicId}` (`PublicPlaylist`, zero PII — no `email`) and `/publicPlaylists/{publicId}/tracks/{trackId}` (`PublicPlaylistTrack`, capped at 100 playable non-local tracks).
  - Public `get`/`list` strictly scoped to `isPublic == true` (plus owner `get`); writes require `email_verified == true`, owner match (`ownerId == request.auth.uid`, immutable after create), strict `hasAll`/`hasOnly` keys, `request.time` timestamps, and HTTPS-only artwork URL validation.
  - Linted cleanly with `npx eslint firestore.rules` (0 errors, 0 warnings via `@firebase/eslint-plugin-security-rules`).
  - **Note on rule deployment**: Calling `DeployRules` / `deploy_firebase` from this session returned `The caller does not have permission`; deploy the updated `firestore.rules` to Firebase project `impressive-client-pg33w` from an authorized Firebase console/CLI session so live reads/writes activate. The frontend degrades gracefully (showing the clean empty state) when rules aren't yet deployed.
- **Pure Helpers & Service (`src/utils/communityPlaylist.ts`, `src/services/communityPlaylistService.ts`)**:
  - Deterministic `pub_<uid>_<playlistId>` IDs so republishing updates in place instead of creating duplicates.
  - Filters out local-only (`source === 'local'` / `blob:`) and unplayable tracks, capping published snapshots at `100` tracks.
  - Uses quota-friendly bounded `getDocs` (`where('isPublic', '==', true), limit(24)`) with a 5-minute in-memory cache and atomic `writeBatch` publish/update/unpublish operations.
- **UI (`src/components/DiscoveryShelves.tsx`, `src/components/CommunityPublishModal.tsx`, `src/components/HomeView.tsx`, `src/components/PlaylistView.tsx`, `src/App.tsx`)**:
  - Added `MiniCommunityShelf` right beneath `MadeForShelf` on `HomeView` using the exact same `ShelfHeader`, scroll rail, `Show all` grid toggle, square rounded-xl cover cards (2x2 collage or custom artwork), `FloatingPlayButton`, and unboxed creator attribution (`UserAvatar` + `<creator> · <N> tracks`). Zero mock/seeded community playlists.
  - Added **Publish** / **Share a playlist** action on the shelf and **Publish** / **Published** button inside `PlaylistView` for owned personal playlists, plus creator attribution and **Unpublish** when viewing your own community playlist.
  - Unit tests added to `src/utils/logic.test.ts` covering deterministic IDs, track filtering, 100-track cap, HTTPS safety, blueprint bounds, sorting, ownership checks, and round-trip mapping.

## 27. Offline Download Accuracy, Options & Source Picker (2026-12-23)
- **Root causes fixed**:
  1. **Loose duration tolerance** in `src/utils/offline.ts`: `evaluateOfflineCandidate()` previously allowed `±max(45s, 45%)`, letting wrong-length uploads like *Last Christmas* (`5:17` vs `4:22`) and *Eyes Without A Face* (`6:45` vs `4:58`) pass as Strong Matches. Tightened to `max(12, min(25, 12%))` in strict mode (`max(25, min(40, 22%))` in relaxed mode), capped match % on drifted durations, and exposed `durationDeltaSec` + `rejectReason`.
  2. **Variant leaks**: Expanded `HARD_JUNK_VARIANT_RE` and `EDIT_VARIANT_RE` to reject `extended`, `club mix`, `12"`, `dub mix`, `rework`, `remake`, `vip`, `flip`, `pudding mix`, `acoustic`, `radio edit`, `demo`, `lo-fi`, `unplugged`, `orchestral`, `choir`, `bass boosted`, `chopped`, `screwed`, `pitched`, and `phonk` unless requested by the target track title/album.
  3. **No post-download duration verification**: `resolveAudioBlobForTrack()` (`src/services/offlineCacheService.ts`) now measures the real downloaded audio blob duration **inside** the candidate loop (`isAudioDurationAcceptable`) before saving to IndexedDB, rejecting mislabeled uploads or silent 30s clips and automatically trying the next candidate.
  4. **Missing Deezer preview fallback on desktop**: Exported `searchDesktopDeezerTracks()` via the existing Rust IPC command `desktop_deezer_public_get` (`src/services/desktopDeezerService.ts`) and wired it (plus web `deezerService.searchTracks`) into `searchDownloadableTracks()`'s direct fallback fan-out when 30s previews are enabled.
- **New UI & Settings Wiring**:
  - Added `offlineStrictMatch?: boolean` (default `true`) to `AppSettings` (`src/types/music.ts`, `src/services/musicService.ts`).
  - Built **`src/components/DownloadSourcePickerModal.tsx`** so users can inspect every candidate's provider/tier, length delta, and match %, audition audio inline, toggle strict match / 30s previews / show all, search custom queries, and **Save Offline / Replace** or **Download File** for any track.
  - Added inline **Download Options** panel, **Retry all** on Failed Downloads, and per-row **Choose source** buttons in **`src/components/OfflineLibrarySection.tsx`**.
  - Added duration-mismatch warning icon (`isSavedTrackDurationMismatch`) + **Choose download source / Replace** actions in **`src/components/TrackTable.tsx`**.
  - Surfaced **Strict track matching**, **Allow 30s preview fallback**, **Download quality**, **Source selection**, and **Download providers** inside **`src/components/SettingsView.tsx`**.
  - Wired `effectiveOfflineOptions`, manual picker mode (`offlineSourceMode === 'manual'`), `handleRetryAllFailedDownloads`, and `<DownloadSourcePickerModal />` in **`src/App.tsx`** (`LibraryView` forwards props cleanly).
- **Tests**: Added strict duration, extended/variant filtering, post-download blob guard, and saved mismatch flag tests to `src/utils/logic.test.ts`.
- **Recheck Fixes (2026-12-24)**:
  - Fixed `buildMergedOfflineTrack()` (`src/utils/offline.ts`) so replacing an already-cached wrong-length full track updates `source`, `formatLabel`, `isPreview`, and `fullDurationSec` immediately in app state instead of retaining stale provider metadata.
  - Replaced substring `.includes()` with word-boundary regex matching in `findDisallowedTag()` (`src/utils/offline.ts`) so titles like `"Discover"` or `"Uncover"` cannot bypass `(Cover)` / `(Live)` rejection.
  - Added a punctuation-stripped query variant (`Shotta's.` → `Shotta s`) and widened secondary query retry slice from `.slice(1, 3)` to `.slice(1, 4)` in `resolveAudioBlobForTrack()` (`src/services/offlineCacheService.ts`) so accented/punctuated titles (e.g., `"Doué"`, `"Shotta's."`) always hit ASCII-folded and title-only fallbacks.
  - Wired `onChooseDownloadSource={handleOpenDownloadSourcePicker}` into `ExploreView`, `ArtistView`, `PlaylistView`, and `SearchView` (`src/App.tsx`) so **Choose source…** / **Replace / choose source…** is available everywhere, not just inside the Offline Library tab.
  - Added an inline warning inside `OfflineLibrarySection` Download Options when all 10 download providers are unchecked.
  - Verified with 178/178 unit tests (`src/utils/logic.test.ts`), `compile_applet`, `lint_applet` (`tsc --noEmit`), and all 3 platform builds (`windows` / `android` without `dist/sw.js`, `web` with `dist/sw.js`).

## 28. Settings Appearance Studio & Advanced Workspace Layout Editor (2026-12-24)
- **Themes & Accent Engine (`src/types/music.ts`, `src/utils/theme.ts`, `src/utils/customization.ts`, `src/index.css`)**:
  - Expanded app themes to 7 curated dark surfaces (`obsidian`, `black`, `glassy`, `midnight`, `forest` Velvet Pine, `sunset` Ember Dusk, `graphite`) and Mini Player surfaces to 7 (`clear`, `glass`, `frosted`, `tinted`, `ambient`, `minimal`, `obsidian`).
  - Added pure, Node-safe customization engine (`src/utils/customization.ts`, persisted under `vesper_ui_customization_v1`) covering accent modes (`theme`, `custom` hex with validation & readable contrast derivation, `artwork` cover match), font presets/scale, corner radius, surface depth, artwork style, ambient glow & glass blur intensity, reduce motion, mini player style (`opacity`, `blurPx`, `lyricScale`, `lyricAlign`, ambient/border glow), workspace layout, 10 ordered/toggleable Home shelves, 5 workspace presets, and validated JSON preset export/copy/import.
  - Fixed CSS dynamic accent override selectors in `src/index.css` to use exact utility tokens (`[class~="..."]`) plus explicit opacity-modifier and hover mappings so hover-only resize handles and translucent tinted badges/cards stay translucent across all themes (instead of `[class*="bg-[#D01840]"]` turning them solid opaque).
- **Appearance Studio (`src/components/AppearanceSettings.tsx`)**:
  - Visual 7-theme gallery (4-column desktop grid), Glassy aurora palette swatches, universal accent color selector with hex input & live swatches, Mini Player Studio with **live preview card** and full controls, plus Typography/Surfaces/Motion tuning.
- **Advanced Workspace Layout Editor (`src/components/AdvancedLayoutEditor.tsx`)**:
  - Interactive click-to-swap live workspace blueprint synced with real DOM layout, sidebar left/right/hide, player bar bottom/floating/top & full/compact, right panel auto/right/left (with `RightPanel` flipped borders & resize delta in `src/components/RightPanel.tsx`), UI density, content max width, 5 one-click presets, JSON export/copy/file import/paste import, Home Page Builder (10 shelves reorder/hide/reset), and TopBar/Sidebar/PlayerBar element visibility toggles.
- **Wiring (`src/components/SettingsView.tsx`, `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/TopBar.tsx`, `src/components/PlayerBar.tsx`, `src/components/HomeView.tsx`, `src/components/MiniPlayer.tsx`, `src/components/DetachedMiniPlayerWindow.tsx`, `src/utils/desktopMiniPlayer.ts`)**:
  - Split Settings into 7 sections (`General`, `Appearance`, `Advanced`, `Library & Storage`, `Playback`, `Sources`, `Hidden & Blocked`).
  - Propagated `miniPlayerStyle` to both inline and detached Mini Player windows (including `mpLyricScale` and `mpLyricAlign`, defaulting to `center` to match classic Vesper).
  - Updated `App.tsx` workspace shell to physically reorder Sidebar, Right Panel, and Player Bar (top/bottom/floating), apply `homeShelves` ordering/visibility, and persist across reloads.
  - Did not modify `firestore.rules` (no `DeployRules` permission) or `src-tauri/` (`cargo` unavailable in container).
- **Verification**:
  - **189/189 unit tests passed** (`bunx tsx --test src/utils/logic.test.ts`), including new coverage for themes, hex validation/accent tokens, Home shelf immutability, clamping bounds, JSON import/export validation, right-panel side resolution, and DOM attribute/CSS var application.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows bun run build:web` (no `dist/sw.js`), and `TAURI_ENV_PLATFORM=android bun run build:web` (no `dist/sw.js`) all succeeded.
  - Live `playwright-cli` browser verification at `1440x900` confirmed theme switching, Mini Player Studio preview/controls, live layout flipping (Sidebar Right + Floating Player Bar + flipped Now Playing toggle), reload persistence, Reset All, zero console errors/warnings, and resolved the round-1 accent-override opacity, 4-column grid, and header alignment defects in round-2 screenshots.







## 29. Reference-Style Settings Redesign, Merged Appearance Studio & Top PlayerBar Fixes (2026-12-24)
- **Settings UI Redesign (`src/components/SettingsView.tsx`, `src/App.tsx`)**:
  - Rebuilt Settings into a calm two-column dark studio layout inspired by the attached reference: compact left rail (`204px` at `lg`, `232px` at `xl`) with rounded search input at top, uppercase micro-group headings (`PREFERENCES`, `LIBRARY & AUDIO`, `SYSTEM`), quiet single-line nav items, and a pinned user/guest profile footer.
  - Replaced heavy stacked card headers with open section titles above hairline-bordered grouped lists (`rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]`) and neutral pill segmented controls (`bg-white/[0.14]` active state).
  - Added a 2-up `Interface Layout` selector on `General` (`Standard Studio` / `Focus Listening`), a top-right close button (`onClose`), and passed `currentTrack` / `isPlaying` from `App.tsx` into `SettingsView`.
- **Merged Appearance & Adaptive Layout Studio (`src/components/AppearanceSettings.tsx`, `src/components/AdvancedLayoutEditor.tsx`)**:
  - Folded `Advanced` directly inside `Appearance` via a clean `Look & Theme | Layout & Advanced` sub-tab switcher (while preserving `requestedSection.section === 'advanced'` deep-link routing straight to `Layout & Advanced`, and searching across both sub-views globally).
  - Made `Look & Theme` adaptive: accent panels expand cleanly per active mode (custom hex picker vs. live artwork color swatch vs. Glassy tints), Mini Player preview reflects the real playing track when active, corner radius, font, blur, opacity, glow, and alignment, and disables unused blur/border controls on `Clear` / `Minimal` surfaces.
  - Upgraded `Layout & Advanced` with 4 adaptive quick layout cards (`Classic`, `Floating Dock`, `Top Deck`, `Focus Mode`), a cleaner theme-aware interactive live blueprint (click to flip Sidebar/Queue or move Player Bar; `+ Sidebar` restore chip in taller Top Bar strip when hidden), smart hidden-sidebar recovery banner (collapses sidebar-only controls when hidden), dynamic contextual descriptions for Player Bar and Queue panel positions, progressive disclosure for `Home Page Sections` (`X of 10 shown`), and collapsible preset JSON paste area.
- **Top-Docked PlayerBar & Sidebar Header Fixes (`src/components/PlayerBar.tsx`, `src/components/EqualizerPopover.tsx`, `src/components/PlaybackToolsPopover.tsx`, `src/components/Sidebar.tsx`)**:
  - Fixed `EqualizerPopover` by declaring and destructuring `openDirection?: 'up' | 'down'` so popovers open downward inside the viewport when the Player Bar is docked at the top.
  - Verified volume slider stays visible (`96px` wide) at `1024x768`, ambient edge glow line sits on the bottom edge of the top bar, and tightened `Sidebar` `"Your Library"` header spacing so the title stays untruncated (`scrollWidth: 74, clientWidth: 74`).
- **Verification**:
  - **189/189 unit tests passed** (`bunx tsx --test src/utils/logic.test.ts`).
  - `TAURI_ENV_PLATFORM=windows bun run build:web` and `TAURI_ENV_PLATFORM=android bun run build:web` both succeeded without `dist/sw.js`.
  - Round 1 & Round 2 `playwright-cli` browser checks verified `1440x900` and `1024x768` layouts, Focus Mode adaptive recovery state, Home Page Sections progressive disclosure, global search across merged Appearance/Layout tabs, Top Deck reload persistence, downward Equalizer popover, visible volume slider, and 0 console errors.

## 30. Adaptive Workspace Studio, PlayerBar Collision Fix & Drag-and-Drop Customization (2026-12-24)
- **Top PlayerBar Collision Fix (`src/components/PlayerBar.tsx`)**:
  - Fixed the `Repeat` / right utility button collision seen around `960–1180px` desktop widths by switching from the rigid `md:grid-cols-[...]` layout to `md:flex md:items-center md:justify-between md:gap-3 lg:gap-4` (`xl:grid` only at `>= 1280px` for `standard` and `track-center`; `md:flex` for `controls-right`), with `shrink-0` on transport/utility zones, `min-w-0 flex-1` on track info, compact button sizing below `lg`, hairline dividers hidden below `lg`, and responsive volume slider widths.
  - Replaced dynamic Tailwind class interpolation on the full-width `edge` scrub bar with static ternary classes (`edgeOnBottom ? 'bottom-0 items-end' : 'top-0 items-start'`), and added `data-player-layout` / `data-progress-placement` plus conditional separators when button groups are hidden.
- **Expanded Adaptive Layout Controls (`src/utils/customization.ts`, `src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/components/RightPanel.tsx`, `src/components/AppearanceSettings.tsx`, `src/App.tsx`)**:
  - Added `playerBarLayout` (`standard` | `track-center` | `controls-right`), `playerBarProgressPlacement` (`inline` | `edge`), `topBarPosition` (`above` | `below` | `hidden` with floating `Show search` / `Show sidebar` restore pills in `App.tsx`), `topBarSearchAlign` (`left` | `center` | `right`), `topBarStyle` (`comfortable` | `compact`), `sidebarStyle` (`full` | `compact` Icon Rail), `sidebarWidth` (`224–380px`), `rightPanelWidth` (`280–440px`), 6 individual Player Bar button toggles (`Share`, `Lyrics`, `Queue`, `Mini Player`, `Tools`, `EQ`), `fontScale` (`90–115%`) in `AppearanceSettings.tsx`, `reorderHomeShelf`, `getLayoutAdaptationSuggestion`, and `SavedUserPreset` helpers (`vesper_saved_presets_v1`).
  - Wired adaptive borders, safe-area padding, dropdown flip directions, and height/alignment updates in `TopBar.tsx`; added two-way `lastSyncedPreferredWidthRef` + `liveWidthRef` syncing in both `Sidebar.tsx` and `RightPanel.tsx` so edge drag-resizing and Settings sliders stay aligned without feedback loops.
  - Updated `SettingsView.tsx` search keywords for all new layout, bar arrangement, width, font scale, undo, and saved layout controls.
- **Drag-and-Drop Workspace Studio (`src/components/AdvancedLayoutEditor.tsx`)**:
  - Added Undo/Redo history stack (up to 25 snapshots), HTML5 drag-and-drop + click-to-move live blueprint (Sidebar, Queue, Top Bar, Player Bar) with dashed drop-zone overlays and hidden-region restore chips, a smart one-click adaptive suggestion banner, modular Player Bar zone arranger preview, grouped `Interface Elements` toggles (`WORKSPACE`, `TOP BAR`, 2-column `PLAYER BAR` grid), drag-and-drop reorderable `Home Page Sections`, and `My Saved Layouts` CRUD (create/apply/delete with theme, accent, mini-player theme, and layout restore).
  - Did not modify `firestore.rules` or `src-tauri/` (Rust desktop binary build not run because `cargo` is unavailable in container).
- **Verification (`src/utils/logic.test.ts` + builds + Playwright)**:
  - **192/192 unit tests passed** (`bunx tsx --test src/utils/logic.test.ts`), covering adaptive layout clamping & suggestions, `reorderHomeShelf`, saved user preset CRUD/cap, and `applyCustomizationToDocument` `dataset.*` updates.
  - `TAURI_ENV_PLATFORM=windows bun run build:web` and `TAURI_ENV_PLATFORM=android bun run build:web` both succeeded without `dist/sw.js`.
  - Round 1 `playwright-cli` browser verification inspected 6 desktop screenshots across `1440x900`, `1280x800`, and `1024x768` (`Classic`, `Top Deck` `track-center` + `edge`, `Top` + `standard` + `inline` exact collision repro, `controls-right` + `Icon Rail` + `Top Bar Below`, and `Home Page Sections` + toggles): zero button overlap, zero console errors, temporary `.playwright-cli/` removed.

## 31. Editable Home Canvas Blueprint, Contextual Inspector & Appearance Polish (2026-12-24)
- **Editable Home Canvas & Contextual Live Inspector (`src/components/AdvancedLayoutEditor.tsx`)**:
  - Replaced the static `"Your Music"` box in the Interactive blueprint with a live, editable `Home Canvas` displaying all 10 `homeShelves` tiles in the active content width, column count, and visible/total count (`Width · N cols · X/10`). Each tile is drag-and-drop reorderable (`reorderHomeShelf`) and click-to-toggle (`toggleHomeShelf`), with inline recovery controls for hidden Sidebar/Top Bar regions.
  - Added a contextual live inspector (`data-testid="blueprint-inspector"`) directly beneath the blueprint with tabs for `Canvas`, `Player Bar`, `Top Bar`, `Sidebar`, and `Queue`, highlighting only the currently active region with the accent border (neutral unselected `Player Bar` styling for a single focal anchor).
  - Replaced the decorative active dot on quick-layout cards with a clean `Active` text label, softened micro-group headings to calm sentence-case, added inline `Width` and `Columns` labels in the `Canvas` inspector, and added a `Cards per row on Home` row inside `Sidebar & Panels`.
- **Home Grid Columns, Visibility Helper & Font Scale Wiring (`src/utils/customization.ts`, `src/index.css`)**:
  - Added `HomeShelfColumnsPreset` (`'auto' | '3' | '4' | '5' | '6'`), `homeShelfColumns` on `UiCustomization` (default `'auto'`, exported via `root.dataset.homeColumns`), and `setAllHomeShelvesVisibility(shelves, visible)`.
  - Fixed unwired `--vesper-font-scale` by adding `html[data-font-preset] { font-size: calc(16px * var(--vesper-font-scale, 1)); }`, plus vertical rhythm rules for `data-density="compact"|"spacious"` and desktop `.lg:grid-cols-6` overrides for `data-home-columns="3"|"4"|"5"|"6"` (applies to expanded `"Show all"` desktop grids; horizontal carousels remain scrollable).
  - Added `.vesper-mini-art` styling so `data-artwork-style="square"|"soft"` visibly updates the live specimen thumbnail.
- **Appearance & Settings Calm Polish (`src/components/AppearanceSettings.tsx`, `src/components/SettingsView.tsx`)**:
  - Refined theme cards to single-elevation surfaces (`border-white/[0.07] bg-[#0c0c10]`) with accessible checkmark contrast (`getReadableTextOnHex`).
  - Added a live `Typography & Surfaces` specimen preview card (`data-testid="surface-live-preview"`) reflecting the active track title/artwork (or fallback), artwork rounding, display font, corner radius, surface depth, and a non-interactive `Sample` accent label.
  - Softened `SettingsView.tsx` navigation group headings to calm sentence-case and expanded search keywords for blueprint, inspector, home canvas, and column grid controls.
- **Verification**:
  - **192/192 unit tests passed** (`bunx tsx --test src/utils/logic.test.ts`), covering `dataset.homeColumns`, `setAllHomeShelvesVisibility`, and `homeShelfColumns` normalization.
  - `TAURI_ENV_PLATFORM=windows bun run build:web` and `TAURI_ENV_PLATFORM=android bun run build:web` succeeded without `dist/sw.js` (no `src-tauri/` or `firestore.rules` changes; native Rust binaries not rebuilt).
  - Round 1 & Round 2 `playwright-cli` browser checks at `1440x900` confirmed clean theme/surface specimen cards, live drag/toggle edits in the `Home Canvas` blueprint, single focal accent border switching across inspector tabs, font scale `115%` with zero clipping, 0 console errors/warnings, and `.playwright-cli/` removed.

## 32. Realistic Home Canvas Preview, Custom Version Switcher & Clean Settings Search (2026-12-24)
- **Realistic Miniature Home Canvas (`src/components/HomeCanvasPreview.tsx`, `src/components/AdvancedLayoutEditor.tsx`)**:
  - Replaced the flat shelf tile buttons inside the Interactive blueprint with `HomeCanvasPreview`, rendering a scrollable vertical miniature Home screen (`Spotlight` banner with artwork + accent play circle, `Recent` 3×2 mini grid, `Trending` numbered rows, `Moods` tabs + cards, `Artists` circles, and dynamic `3/4/5/6` column card shelves) synced live to `maxContentWidth`, `homeShelfColumns`, `cornerRadius`, `artworkStyle`, and resolved `accentHex`.
  - Kept shelf rows clean at rest on desktop (reveal ↑ / ↓ / Hide actions on hover/focus while remaining accessible on touch), wired drag-and-drop shelf reordering (`reorderHomeShelf`), inline `+ Sidebar` / `+ Top Bar` restore buttons, and a compact `Hidden:` shelf restore tray beneath the canvas.
- **Custom User Versions (`src/components/VersionSwitcherBar.tsx`, `src/utils/customization.ts`, `src/components/SettingsView.tsx`, `src/components/AdvancedLayoutEditor.tsx`)**:
  - Added `VersionSwitcherBar` across both `Look & Theme` and `Layout & Advanced` tabs inside Appearance Settings with active swatch + name + `Saved` / `Unsaved changes` state, one-click `Revert` (restore saved snapshot), `Update` (overwrite active version), `Save version` / `Save as new` inline form, and quick-switch horizontal tabs.
  - Added `ACTIVE_PRESET_ID_STORAGE_KEY`, `updateSavedPreset`, `renameSavedPreset`, `duplicateSavedPreset`, `doesPresetMatchState`, `loadActivePresetId`, and `saveActivePresetId` in `src/utils/customization.ts`, and lifted `savedPresets` / `activePresetId` state to `SettingsView.tsx` so `VersionSwitcherBar` and `My Versions` (with `VersionMiniBlueprint` thumbnails, inline Rename, Duplicate, Update, and Delete) stay synchronized.
- **Upgraded Settings Search (`src/utils/settingsSearch.ts`, `src/components/SettingsView.tsx`)**:
  - Added `src/utils/settingsSearch.ts` with token matching (`tokenizeSettingsQuery`, `matchesSettingsQuery`), ordered category summaries (`summarizeSettingsSearchCategories`), and quick search suggestions (`SETTINGS_QUICK_SEARCH_SUGGESTIONS`).
  - Integrated category filter tabs (`All N` plus per-category counts) in Search Results, made `Interface Layout` and `VersionSwitcherBar` searchable, gated `forceExpandSections` so `Home Page Sections` only auto-expands when searching Home shelf terms, added `Escape`-to-clear on search inputs, and added clickable recovery suggestions in the no-match state.
- **Verification**:
  - **193/193 unit tests passed** (`bunx tsx --test src/utils/logic.test.ts`).
  - `TAURI_ENV_PLATFORM=windows bun run build:web` and `TAURI_ENV_PLATFORM=android bun run build:web` succeeded without `dist/sw.js`; `tsc --noEmit` and Vite applet build succeeded (no `src-tauri/` or `firestore.rules` changes).
  - Round 1 & Round 2 `playwright-cli` browser checks across `1440x900` desktop and `390x844` mobile confirmed saving/switching/reverting/updating/renaming/duplicating/deleting versions with reload persistence, clean `HomeCanvasPreview` interactions, structured Settings search with category filtering and empty-state recovery, zero mobile horizontal overflow, 0 console errors/warnings, and `.playwright-cli/` cleaned up.

## 33. Share Track & Share Playlist Desktop/Static Fix (2026-12-24)
- **Root Cause**: `Share Track` and `Share Playlist` posted exclusively to `/api/tracks/share` and `/api/playlists/share`. On Windows Tauri desktop and the static Cloudflare Workers host (`https://vesper.ds-yukas.workers.dev`), those Express routes do not exist, causing `Failed to fetch` immediately when clicking **Create Link** (reproduced in screenshot for *Douwi Douwi* by *7liwa*).
- **Fix (`src/utils/playlistShare.ts`, `src/App.tsx`, `src/components/Modals.tsx`)**:
  - Added compact, UTF-8 safe, zero-dependency URL-hash share encoders/decoders (`#st=...` for tracks, `#sp=...` for playlists, validated through `sanitizeSharedTrackPayload` / `sanitizeSharedPlaylistPayload` with a 24 KB limit).
  - Updated `createShareLinkForTrack` and `createShareLinkForPlaylist` to skip doomed API calls when `shouldPreferDirectKeylessApi()` is true, validate responses with `isJsonApiResponse()`, and seamlessly fall back to self-contained `#st=` / `#sp=` links if the share backend is unreachable or returns non-JSON.
  - Updated incoming share URL handling and `Start Party` link pasting to decode `#st=` / `#sp=` links locally with zero server calls, strip share hash params cleanly on close (`stripShareParamsFromHash`), and humanize raw network errors (`formatShareErrorMessage`).
  - Added a subtle `"Direct link — works across web and desktop without a server."` note beneath generated direct links in both modals.
  - Added round-trip UTF-8 regression tests in `src/utils/logic.test.ts` covering track/playlist encoding, decoding, hash stripping, malformed inputs, and error formatting.



## 34. Direct Discord `Play Track` & Real-Time `Listen Along` Overhaul (2026-12-24)
- **Root Causes**:
  - `Play Track` previously emitted `?q=<title artist>`, causing `App.tsx` to redirect straight to the Search page instead of playing the track directly.
  - `Listen Along` had no live cross-device backend on the static Cloudflare Workers host (`https://vesper.ds-yukas.workers.dev`) or Windows desktop Tauri, falling back to a one-shot `?at=<unixStart>&listen=1` snapshot.
- **Direct Playback Fix (`src/utils/desktopShell.ts`, `src-tauri/src/discord_rpc.rs`, `src/App.tsx`, `src/services/audioEngine.ts`)**:
  - `buildDiscordTrackUrl()` now generates compact direct URLs (`?v=<ytId>&ti=...&ar=...&du=...[&im=...]`, or `?s=<2char>&su=<https>&ti=...&ar=...&du=...`) capped at 480 bytes (reserving room inside Discord's 512-byte limit for `&at=...&listen=1` / `&autoplay=1`), dropping artwork first if needed and keeping legacy `?q=` compatibility for older links and callers.
  - `sanitizeDiscordButtonUrl()` / Rust `sanitize_button_url()` now allow `#` hash fragments on `https://vesper.ds-yukas.workers.dev`, and Rust `append_button_params()` inserts query params before any `#fragment` without duplicating keys.
  - Startup deep-link handling in `src/App.tsx` plays direct `?v=` / `?s=&su=` tracks immediately without redirecting to Search (and resolves legacy `?q=` links silently in the background when `autoplay=1` / `listen=1`).
  - Added `onAutoplayBlocked` callback in `src/services/audioEngine.ts` + 2.2s YouTube IFrame check to surface a clean one-tap unlock prompt (`ListenAlongBanner`) whenever browsers block unmuted autoplay.
  - **Bug caught & fixed during live browser verification**: initial library hydration (`setTracks(mergedTracks)`) previously wiped out runtime-injected Discord deep-link tracks, leaving PlayerBar stuck on `"Select a track to start listening."` — fixed by preserving active/deep-link tracks during hydration, skipping stale restored sessions when a deep link is active, and upserting `trackToPlay` in `playTrack()`.
- **Real-Time Firestore `Listen Along` (`src/utils/listenAlong.ts`, `src/services/listenAlongService.ts`, `src/components/ListenAlongBanner.tsx`, `src/components/PartyDrawer.tsx`, `src/components/SettingsView.tsx`, `firebase-blueprint.json`, `firestore.rules`)**:
  - Added pure session helpers (`listenAlong.ts`) for 6–12 char codes, drift correction (`2.4s` normal / `0.8s` forced), stale checks (6h), track sanitization, and compact `<= 512`-byte `?la=<CODE>&listen=1&v=<ytId>...` invite links.
  - Added Firestore `listenSessions/{sessionId}` + `listeners/{listenerId}` live sync service (host writes strictly on play/pause/seek/track/rate changes, never on ticks; graceful fallback to time-anchored `?v=...&at=...&listen=1` links when signed out or if rules aren't deployed).
  - Added floating `ListenAlongBanner` (autoplay unlock, silent resolve, hosting bar with listener count/copy/stop, and follower bar with live timestamp/resync/leave).
  - Exposed **Discord Live Listen Along** inside `PartyDrawer` (Web + Desktop) and `SettingsView` (Desktop Discord section).
- **Verification**:
  - **195/195 unit tests passed** (`npx --yes tsx --test src/utils/logic.test.ts`).
  - `npx eslint firestore.rules` passed cleanly; `compile_applet` and `lint_applet` (`tsc --noEmit`) passed cleanly.
  - All 3 platform builds succeeded (`WINDOWS_OK_NO_SW`, `ANDROID_OK_NO_SW`, `WEB_OK_WITH_SW`).
  - Live `playwright-cli` verification confirmed direct `Play Track` (`?v=...&autoplay=1`) stays on Home, strips URL params, and loads/plays *Khssara — Duke* immediately in PlayerBar; direct `Listen Along` (`?v=...&at=...&listen=1`) jumps directly to the live timestamp with the `ListenAlongBanner` prompt; and the Party Drawer shows the `Discord Live Listen Along` card cleanly with 0 app console errors. `.playwright-cli/` cleaned up.
- **Manual Follow-Ups Required**:
  1. **Deploy `firestore.rules` manually** in Firebase Console (project `impressive-client-pg33w`, DB `ai-studio-vesper-2d3c1a6e-f843-4b74-8ac4-94f3a8400a4b`) — `deploy_firebase` returned `GraphQL errors: The caller does not have permission`. Until deployed, live Firestore `listenSessions` sync returns `permission-denied` and falls back to time-anchored `?v=...&at=...&listen=1` links.
  2. **Rebuild Windows desktop app** via `.github/workflows/release-windows.yml` so the `src-tauri/src/discord_rpc.rs` changes ship in the installer (`cargo` is not available in this container).

## 35. Discord Card Logo & Duplicate Vesper/Album Fix (2026-12-24)
- **Root Causes (from Discord screenshots vs Spotify)**:
  - Discord renders `Listening` (`type: 2`) cards as: Header (`Listening to Vesper`), Line 1 (`details`), Line 2 (`state`), Line 3 (`assets.large_text`).
  - Falling back to `large_text: "Vesper"` printed `"Vesper"` twice on singles (*DIPLOMATICO* by *ElGrandeToto*), and older installed Windows `.exe` builds also put `artist · album` in `state` while repeating `album` in `large_text` (*BLUE LOVE* / *ARABIA / BLUE LOVE*, *DAZOU LYAM* / *BLÉDARD*).
  - Idle state also repeated `"Vesper"` in `details` and `large_text`.
  - `VESPER_LOGO_ASSET = "vesper_logo"` never rendered when unuploaded in the Discord Developer Portal; replaced with the verified live HTTPS URL `https://vesper.ds-yukas.workers.dev/pwa-512x512.png` (HTTP 200 `image/png`).
- **Fixes (`src-tauri/src/discord_rpc.rs`, `src/utils/desktopShell.ts`, `src/App.tsx`, `src/utils/logic.test.ts`)**:
  - Switched Rust `VESPER_LOGO_ASSET` → `VESPER_LOGO_URL = "https://vesper.ds-yukas.workers.dev/pwa-512x512.png"` for `small_image` and fallback/idle `large_image`.
  - Expanded `is_meaningful_album` (Rust) and added `sanitizeDiscordAlbumForPresence` + `buildDiscordPresenceText` + `VESPER_DISCORD_LOGO_URL` (TS) to filter `"Single"`, `" - Single"`, `" (Single)"`, `"Vesper"`, platform names (`"YouTube Music"`, `"Audius"`, etc.), and albums matching title or artist.
  - Omitted `assets.large_text` whenever there is no meaningful album (giving singles a crisp 2-line Spotify-style card) or when `state` already shows the album; changed idle to `Browsing library` / `Picking the next track` (or `@handle`) with no `large_text`.
  - Wired `sanitizeDiscordAlbumForPresence` into `src/App.tsx` before `buildDiscordPresenceKey` and `syncDiscordRpcPresence`.
- **Verification**:
  - **196/196 unit tests passed** (`npx --yes tsx --test src/utils/logic.test.ts`).
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and all 3 platform builds (`WINDOWS_OK_NO_SW`, `ANDROID_OK_NO_SW`, `WEB_OK_WITH_SW`) passed cleanly.
- **Notes / Manual Follow-Ups**:
  - Discord's tiny monochrome icon next to `"Listening to Spotify"` is reserved strictly for Discord's native first-party Spotify connection; custom RPC apps can only show their logo via `small_image` / fallback `large_image` and their **App Icon** inside the Discord Developer Portal (upload `public/pwa-512x512.png` under *General Information → App Icon* for app listings).
  - Rebuild the Windows desktop installer via `.github/workflows/release-windows.yml` so the updated `src-tauri/src/discord_rpc.rs` ships (`cargo` is unavailable in this container).

## 36. Cloud Sync Fix, Spotify Playlist Recheck Overhaul & Responsive PlaylistView (2026-12-24)
- **Cloud Sync Root Cause & Fix (`src/utils/cloudSync.ts`, `src/services/firebaseService.ts`, `src/App.tsx`)**:
  - Fixed critical bug in `saveCloudLibraryState` where initial creation returned boolean `true` (`existingCreated ?? true`) instead of a timestamp/null, poisoning subsequent updates against Firestore rules (`data.createdAt is timestamp`). Added `isTimestampLike(val)` validation and now return `existingCreated ?? null`.
  - Added `extractFirestoreErrorMessage` and `formatCloudSyncError` to surface real error categories (`permission-denied`, `unauthenticated`, `resource-exhausted`, `invalid-argument`, vs. genuine offline/network errors) instead of always displaying `"Cloud sync failed. Check your connection."`.
  - `handleSyncNow` now clears `cloudCreatedAtCacheRef`, retries once after `ensureUserRootDocuments(user)` on permission errors, and displays the formatted error message.
- **Spotify Imported Playlist Update Recheck Fix (`src/utils/playlistSync.ts`, `src/utils/spotifyEmbed.ts`, `src/services/spotifyImportService.ts`, `src/services/musicService.ts`, `src-tauri/src/desktop_spotify.rs`, `src/App.tsx`)**:
  - Added `PLAYLIST_OPEN_RECHECK_COOLDOWN_MS` (2 min), `PLAYLIST_SYNC_FAILURE_BACKOFF_MS` (5 min), `isSpotifyPlaylistSourceUrl` (covers `/playlist/`, `intl-xx`, `/embed/playlist/`, `/user/{user}/playlist/`, and `spotify:playlist:` URIs), `isPlaylistDueForOpenRecheck`, and `shouldBackoffPlaylistSync`.
  - Upgraded `diffImportedPlaylistRows` with Unicode diacritic stripping (`Doué` vs `Doue`), `- Topic` stripping, edition-suffix normalization, and multi-artist overlap matching while keeping distinct variants (`- Slowed`) separate.
  - Guarded `buildSpotifyMetadataFromResponses` and `checkSpotifyPlaylistUpdates` so oEmbed-only fallback responses on playlists never fabricate a bogus track named after the playlist itself.
  - Added `Accept-Language: en-US,en;q=0.9` and safe allowlisted redirect following (up to 2 hops on `https://open.spotify.com`) in `src-tauri/src/desktop_spotify.rs`.
  - Wired automatic recheck 800ms after opening a `spotify_link` playlist (2-min cooldown), failure backoff in background `runDueCheck`, immutable `spotifyUri`/`isrc` enrichment onto matched tracks, cover backfill when `useAutoCollage !== false`, and `handleLinkPlaylistSourceUrl` for legacy imports missing `sourceUrl`.
- **PlaylistView Sync UI & Responsive Toolbar (`src/components/PlaylistView.tsx`)**:
  - Added compact `Sync` button directly in the action bar for synced Spotify playlists and an inline `Link to sync` button + Spotify URL form for legacy `spotify_link` imports missing `sourceUrl`.
  - Tightened action bar padding and added `min-w-0 flex-wrap` with `shrink-0 whitespace-nowrap` on `Drag rows to reorder` so controls wrap cleanly with zero horizontal clipping even with the Right Panel open.
- **Discord Deep-Link Metadata Upgrade Fix (`src/App.tsx`)**:
  - Caught during live browser verification: if a stale cached track in `localStorage`/session storage had placeholder metadata (`YouTube Track`, `Shared Track`, `Unknown Artist`), incoming richer Discord direct-play deep links (`?v=...&ti=...&ar=...`) previously kept the placeholder title/artist during state merge and hydration. Fixed both `deepLink.directTrack` upsert and hydrated `mergedTracks` merge so richer deep-link metadata cleanly replaces placeholder entries.
- **Verification**:
  - **199/199 unit tests passed** (`npx --yes tsx --test src/utils/logic.test.ts`).
  - `compile_applet` and `lint_applet` (`tsc --noEmit`) passed cleanly.
  - All 3 platform builds succeeded (`WINDOWS_OK_NO_SW`, `ANDROID_OK_NO_SW`, `WEB_OK_WITH_SW`).
  - Live `playwright-cli` verification at `1440x900` (with Right Panel open) confirmed `Deaduo` displays `Auto-sync on · 1m ago` and `Sync` with zero overflow/clipping (`mainClientW: 872, mainScrollW: 872, clippedButtons: []`), `Deaduo Legacy` displays `Link to sync` with the inline Spotify URL form, and Discord deep-link `?v=hVAFYXNcCRA&ti=Kilowat&ar=Stormy&du=195&autoplay=1` cleans the URL and upgrades placeholder `YouTube Track` metadata to `Kilowat` / `Stormy`. `.playwright-cli/` cleaned up.
- **Manual Follow-Ups Required**:
  1. **Rebuild Windows desktop installer** via `.github/workflows/release-windows.yml` to ship the Rust updates in `src-tauri/src/desktop_spotify.rs` (and earlier `discord_rpc.rs`; `cargo` is unavailable in this container).
  2. **Deploy latest `firestore.rules` manually** in Firebase Console if cloud sync still reports a permissions error (`deploy_firebase` previously failed with `The caller does not have permission`).
  3. **Live Spotify playlist syncing on static web host** (`vesper.ds-yukas.workers.dev`) requires a running `/api/spotify/metadata` backend configured via `VITE_API_BASE_URL` (Windows desktop fetches public Spotify embed/oEmbed directly in Rust).

## 37. Full-Track Upgrade Across All Playback Paths & 30s Preview Prevention (2026-12-24)
- **Root Causes Identified (from `"boom like do 30 sec musics"` + `Ailleurs (feat. Lefa)` at `0:17 / 0:30` screenshot)**:
  1. Only `playTrack()` triggered `resolveFullTrack` / `pickBestFullTrackMatch`; advancing via `handleNext`, `handlePrev`, `crossfade`, Autoplay, `handleSmartShufflePlay`, `handleMoreLikeThis`, block-skip, or session restore left 30-second Deezer/iTunes previews playing stuck at `0:30`.
  2. `YouTubeMiniDock` background-pause fallback (`src/App.tsx`) queried `deezerService.searchTracks` and used `pickBestFullTrackMatch(...) ?? usable[0]`, silently switching full-length songs mid-playback onto 30-second Deezer previews whenever YouTube paused in the background and Audius/Jamendo had no hit.
  3. `rerankWithMMRAndDiversity` (`src/utils/vibeQueue.ts`) fell back to raw `vibePool` (mixing 30s previews into top slots) whenever fewer than 6 full on-vibe songs existed, and `enforceDiversityOrder` (`src/utils/discoveryEngine.ts`) jittered full tracks and previews together, letting previews jump ahead in mixes.
  4. `server.ts` YouTube Music search (`searchYouTubeMusicSongs`) allowed `25–39s` teaser clips instead of matching `innertube.ts`'s `40s` minimum floor.
- **Key Fixes**:
  - **`src/services/fullTrackResolverService.ts`**: Exported `needsFullTrackUpgrade`, `mergeResolvedFullTrack`, and `filterFullLengthFallbackCandidates` (strictly excluding `isPreview`, `preview`, `deezer`, `youtube`, `radio`, and `< 45s` clips) and guarded `pickBestFullTrackMatch` against preview candidates even on ISRC matches.
  - **`src/App.tsx`**:
    - Replaced the `playTrack()`-only resolver with a centralized `[currentTrack?.id, effectiveOffline]` effect (`swapPreviewTrackInState` + `resolveFullTrack`) so ANY 30s preview entering playback by any route immediately upgrades to the full-length recording while keeping original album cover art, year, and album title.
    - Applied instant local matching (`resolveLocalFullTrackImmediate`) across `handleNext`, `handlePrev`, `crossfade` (preventing crossfade into un-upgraded previews), `handleSmartShufflePlay`, `handleMoreLikeThis`, `handleBlockCurrentTrack`, and `handleBlockCurrentArtist`.
    - Pre-upgrades upcoming queued previews ~20s early in the gapless prefetch `useEffect` and resolves top preview candidates inside `fetchSimilarForAutoplay` before returning `picks`.
    - Hardened `YouTubeMiniDock` background-pause fallback (and error fallback) with `filterFullLengthFallbackCandidates` (replacing Deezer preview lookup with Internet Archive and removing the `?? usable[0]` preview fallback).
  - **`src/utils/vibeQueue.ts` & `src/utils/discoveryEngine.ts`**: Always select full-length tracks strictly before any 30s preview fallback in `rerankWithMMRAndDiversity` and partition full playable tracks, 30s previews, and metadata fallbacks separately before seeded jitter in `enforceDiversityOrder`.
  - **`server.ts`**: Raised `searchYouTubeMusicSongs` minimum track duration from `25s` to `40s`.
- **Verification**:
  - **201/201 unit tests passed** (`npx --yes tsx --test src/utils/logic.test.ts`).
  - `compile_applet` and `lint_applet` (`tsc --noEmit`) passed cleanly.
  - Sequential builds passed for Windows, Android, and Web PWA (`dist/` + `sw.js`).
  - Live `playwright-cli` verification on `http://localhost:3000` confirmed clicking **Next track** onto a queued 30s Deezer preview (`Ailleurs (feat. Lefa)` by `ElGrandeToto`, `0:30`) automatically resolved and switched to the full `4:01` track with toast `Playing full version of "Ailleurs (feat. Lefa)"`. `.playwright-cli/` cleaned up.

## 38. Desktop Offline Downloads, Sync Preservation, New Open Archive Provider & Playlist/Offline UI Polish (2026-12-24)
- **Root Causes Found (Live CORS & Code Audit)**:
  1. **3 Working Desktop Full-Audio Providers Were Disabled**: `openverseService.ts`, `searchFmaViaServer` (`offlineCacheService.ts`), and `searchPhishinViaServer` (`offlineCacheService.ts`) all returned `[]` when `shouldPreferDirectKeylessApi()` was `true` (Tauri desktop), even though `api.openverse.org`, `archive.org` (FMA/Netlabels/Open Audio collections), and `phish.in` API v2 + audio CDNs all return `200/206` with `Access-Control-Allow-Origin: *`.
  2. **Slow/Sequential Archive.org Lookups**: `internetArchiveService.ts` queried `metadata/<id>` sequentially in a loop (`rows=4`) and picked the first `.mp3` even on multi-track items.
  3. **Jamendo Links Leaking via Openverse**: Openverse returns `prod-1.storage.jamendo.com` URLs; added `isJamendoHostedUrl()` guard across `src/utils/offline.ts`, `src/services/openverseService.ts`, `src/services/offlineCacheService.ts`, and `server.ts` `/api/audio/resolve` so Jamendo remains strictly stream-only.
  4. **Stuck `"Already saving a playlist for offline playback…"` Glitch**: `handleSavePlaylistOffline` (`src/App.tsx`) relied on React state closure (`playlistDownloadProgress.running`) without a ref lock, lacked `try/finally` reset, had no `AbortController`/Cancel button, and waited up to `30s × 2 × 14` attempts per track on unreachable mirrors.
- **Key Fixes**:
  - **Direct Desktop Providers & New Open Archive Source (`src/utils/offline.ts`, `src/services/openverseService.ts`, `src/services/internetArchiveService.ts`, `src/services/offlineCacheService.ts`)**:
    - Enabled Openverse (`excludeJamendo: true`), Free Music Archive (`collection: freemusicarchive OR netlabels`), and Phish.in (`phish.in/api/v2/search/...`) directly on Tauri desktop with full `AbortSignal` support.
    - Added **Open Archive** (`id: 'netlabels'`, querying Archive.org `opensource_audio OR audio_music`, `200 ACAO: *`, `source: 'archive'`) as a new legal full-length desktop+web download provider (`directDesktop: true`).
    - Marked `ccmixter` as `directDesktop: false` (returns no CORS header directly; works via server proxy on web).
    - Added `pickBestArchiveAudioFileClient()` and parallelized `metadata/<id>/files` lookups via `Promise.allSettled`.
    - Tightened `fetchAudioBlob` timeout to `15s`, skipped wasted retries on CORS/network/MIME/error-page failures, capped fallback attempts (`8` full / `4` preview), and wired `AbortSignal` cancellation everywhere.
  - **Playlist Sync Keeps User-Added Songs (`src/utils/playlistSync.ts`, `src/services/spotifyImportService.ts`, `src/App.tsx`)**:
    - Verified `mergeSyncedPlaylistTracks()` always preserves existing user-added track IDs without removing or reordering them.
    - Added `countCustomTracksPreserved(existingTracks, remoteRows)` and surfaced `preservedLocalCount` in `checkSpotifyPlaylistUpdates` so sync toasts explicitly confirm kept user songs (e.g. `"Deaduo" is up to date · kept 2 of your added songs.`).
  - **Cancelable Offline Downloads (`src/App.tsx`, `src/components/PlaylistView.tsx`, `src/components/LibraryView.tsx`, `src/components/OfflineLibrarySection.tsx`)**:
    - Replaced stale state guard with `playlistDownloadRunningRef` + `playlistDownloadAbortRef`, wrapped `handleSavePlaylistOffline` in `try/finally`, tracked `previewCount`, and added **Stop / Cancel** buttons + live progress bars in both `PlaylistView` and `OfflineLibrarySection`.
  - **Playlist & Offline UI Enhancements**:
    - Streamlined `PlaylistView` action bar onto **one crisp desktop row** with subtle divider, compact icon buttons (`Share`, `Collaborate`), `Stop` pill during downloads, and sync tooltip clarifying user-added songs stay.
    - Upgraded `OfflineLibrarySection` `Download Options`: removed truncated `"Fallback when no full copy exi..."` copy, removed harsh double outline ring on `Download Options`, replaced awkward `flex-wrap` provider list with a balanced **responsive grid** (`grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5`) showing `Full` / `30s` / `Web` labels, **`Full only`** / **`Enable all`** shortcuts, desktop proxy note for ccMixter, and improved empty state.

## 39. Collaborative Playlist Hardening, Auto-Syncing Published Playlists (Darbe) & Pointer-Event Drag-and-Drop (2026-12-24)
- **Root Cause of Broken Desktop Drag-and-Drop**:
  - Tauri v2 enables `dragDropEnabled: true` by default in `src-tauri/tauri.conf.json`. On Windows WebView2, that intercepts HTML5 `dragstart`/`dragover`/`drop` events and shows a forbidden cursor. Keeping `dragDropEnabled: true` preserves native OS audio-file drop into Vesper while replacing internal dragging with a zero-dependency **pointer-event drag manager**.
- **Pointer-Event Drag Manager & Persistent Library Ordering**:
  - Added `/src/utils/pointerDrag.ts` (`startPointerDragCandidate`, `subscribePointerDragState`, `subscribePointerDragCommit`, `shouldSuppressClickAfterDrag`, `hasCrossedDragThreshold`, `cancelActivePointerDrag`) with 5px drag threshold, Escape cancellation, `requestAnimationFrame` auto-scroll, and `document.elementsFromPoint` hit-testing (`data-vesper-drop-zone`, `data-vesper-drop-key`, `data-vesper-drop-index`, `data-vesper-drop-list`).
  - Added `/src/utils/libraryOrder.ts` (`vesper_library_order_v1` in `localStorage`) supporting unified persistent reordering across **`Liked Songs`**, **`Offline`**, and all playlists (`pl:<id>`).
  - Added `/src/components/DragGhost.tsx` floating obsidian preview pill with contextual hints (`Add to Liked Songs`, `Save offline`, `Add to playlist`).
  - Updated `Sidebar.tsx`, `TrackTable.tsx`, and `RightPanel.tsx` to use pointer-event dragging with glowing `#F06078` drop indicators, direct title-button dragging (`data-drag-handle="true"`), and post-drag click suppression; mounted `<DragGhost />` in `App.tsx`.
- **Collaborative Playlist Fixes (`src/utils/collabPlaylist.ts`, `src/services/collabPlaylistService.ts`, `src/App.tsx`)**:
  - Added `isCollabShareableTrack()` rejecting `local`, `!playable`, `blob:`, and `data:` URLs; tightened `collabTrackToTrack()` playability checks; filtered seed tracks and guarded add/bulk-add flows with email-verification checks and clear skip/duplicate toast counts.
  - Guarded `joinCollabPlaylist()` against unverified emails, owner self-joins, and already-member joins; blocked owner from leaving via `leaveCollabPlaylist()`.
  - Checked `getDoc(inviteRef)` before `batch.update` in `updateCollabInviteEnabled()` and `updateCollabPlaylistDetails()` so missing invite docs no longer crash updates.
  - Fetched actual `tracks` and `members` subcollection docs before deleting in `deleteCollabPlaylistCompletely()` (chunked at 400 tracks) to avoid orphan docs.
  - Added optimistic `collabTracksById` rollback in `handleMovePlaylistTrack` / `handleReorderPlaylistTrack` if `reorderCollabTracks()` fails.
- **Published Playlists (Darbe) Automatic Sync (`src/utils/communityPlaylist.ts`, `src/services/communityPlaylistService.ts`, `src/App.tsx`, `CommunityPublishModal.tsx`, `PlaylistView.tsx`)**:
  - Fixed `publishPublicPlaylist()` wiping existing `genre` to `''` when `overrideGenre` was omitted.
  - Added `buildPublishedSyncFingerprint()` and `shouldAutoSyncPublishedPlaylist()` plus a debounced (1.5s) auto-sync effect in `App.tsx` that tracks a baseline fingerprint on load (no spurious writes), syncs regular and owned collaborative playlists when songs/order/details/Spotify sync change, preserves custom Darbe metadata/genre when unchanged, updates `communityPlaylists` state immediately, and warns once if all online tracks are removed.
- **Verification**:
  - Unit tests (`src/utils/logic.test.ts`): **210/210 passed**.
  - TypeScript lint (`lint_applet`), `compile_applet`, `npm run build`, and `TAURI_ENV_PLATFORM=windows npm run build:web` all passed cleanly.
  - Live browser verification (`playwright-cli`, desktop `1440×900` + mobile `390×844`, 0 console errors/warnings): verified dragging `Deaduo` above `Liked Songs` (persisted across reload via `vesper_library_order_v1`), reordering `After Dark` above `IMITADORA FUNK (Slowed)` (persisted + collage updated), dragging `After Dark` onto `Liked Songs` (highlighted ring + `Add to Liked Songs` ghost hint + persisted count `1`), dragging `Last Christmas` onto `Night Drive` (`2 tracks` → `3 tracks`), `Join shared playlist` modal, and zero mobile horizontal overflow (`390 === 390`).

## 40. MiniPlayer Glitch Fix, TopBar Explore with Vesper Logo, Labs in Profile Menu & Library Header Upgrade (2026-12-24)
- **MiniPlayer Click-Through & Karaoke Sweep Fixes (`src/components/MiniPlayer.tsx`, `src/App.tsx`)**:
  - Replaced the double-shadow `clipPath` karaoke sweep in both Ghost Mode and synced lyrics rows with a single-shadow **3-layer feathered `maskImage` sweep** (`text-transparent` shadow base + un-shadowed muted base + soft-edge white reveal), eliminating harsh vertical mid-letter slices and doubled outlines.
  - Moved the `Click-through lyrics · Ctrl+Shift+L · Unlock` pill from `top-[68px]` (which overlapped the Hero banner title) to `bottom-[94px]` cleanly above `PlayerBar`, and removed the redundant overlapping toast on enable.
  - Updated the global `Ctrl+Shift+L` handler so on desktop (`isDesktopRuntime`) it opens the detached transparent OS mini player window instead of the in-app overlay on top of `Your Library` (falling back to in-app only if window creation fails).
- **TopBar Upgrade (`src/components/TopBar.tsx`, `src/App.tsx`)**:
  - Integrated **Explore** directly into the right edge of the unified search bar behind a subtle vertical hairline divider using the **Vesper `"V"` logo** (`/assets/aistudio/image_4f65ae0c.png`), with active crimson ring highlight when on Explore.
  - Moved **Labs** into the circular **Profile dropdown menu** alongside Import and Settings.
  - Elevated TopBar polish (`backdrop-blur-xl`, refined Home & search focus surfaces, balanced spacing).
- **Sidebar / Your Library Upgrade (`src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Removed the `Explore` and `Labs` sidebar navigation block so `Your Library` sits cleanly directly under the Vesper brand header.
  - Removed the **Expand Library width** (`Maximize2`/`Minimize2`) button.
  - Added an **Import** shortcut icon button (`FileUp`) with a crisp popover (`Import by link` / `Import CSV file`, centered cleanly inside the sidebar via `-right-12`) in both the expanded `Your Library` header and the collapsed rail.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **210/210 passed**.
  - `compile_applet`, `lint_applet`, `npm run build`, and `TAURI_ENV_PLATFORM=windows npm run build:web` all succeeded with 0 errors.
  - Live browser verification (`playwright-cli`, `1440×900` + `390×844`, 0 console errors/warnings): caught and fixed two visual issues during inspection (Import popover left-edge clipping → `-right-12`; click-through toast colliding with the `Unlock` pill at `bottom-[94px]` → removed redundant enable toast). Verified Home, Import popover, Profile menu with `Labs`, active `Explore` button, clean `Unlock` pill, and zero mobile horizontal overflow (`390 === 390`).

## 41. Sidebar Import Cleanup, Karaoke Edge Polish & Recent Feature Recheck (2026-12-25)
- **Removed `Import CSV file` Popover from `Your Library` Header (`src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Replaced the sidebar header import dropdown/popover (`FileUp` + `Import CSV file`) with a direct 1-click **`Link2`** button (`Import playlist by link`) in both the expanded `Your Library` header and the collapsed rail, keeping `Import CSV` available inside the TopBar Profile dropdown and Import dialog.
- **Audit Fixes & Edge-Case Hardening**:
  - **MiniPlayer Karaoke Sweep (`src/utils/lyricsMiniPlayer.ts`, `src/components/MiniPlayer.tsx`)**: Extracted `computeKaraokeSweepMask(fillPct)` so `fillPct <= 0.1` stays completely unlit (no premature 5% leading glow) and `fillPct >= 99.5` switches to `'none'` (crisp solid white through the final character).
  - **Import Modal (`src/components/Modals.tsx`)**: Added `Escape` key and backdrop click dismissal to `ImportCsvModal` (`Import from Spotify`) and updated its subtitle to list active providers (`YouTube, Audius, and Open Archive`).
  - **Drag Polish (`src/components/Sidebar.tsx`, `src/components/TrackTable.tsx`, `src/components/RightPanel.tsx`, `src/components/DragGhost.tsx`)**: Hid row delete buttons and floating hover action bars while actively dragging items, and added image-load `onError` fallback on `DragGhost` so broken artwork falls back to an icon.
  - **TopBar Menu Hygiene (`src/components/TopBar.tsx`)**: Closed `accountMenuOpen` on **Home**, **Explore**, `Cmd/Ctrl+K`, and search focus.
  - **Collab, Darbe Auto-Sync & Desktop Shortcut Guards (`src/services/collabPlaylistService.ts`, `src/App.tsx`)**: Preserved `useAutoCollage` in `updateCollabPlaylistDetails` when omitted, cleared pending Darbe auto-sync timers on `baseline`/`unchanged`/`no_tracks` transitions, and added a `detachedMiniPlayerOpeningRef` guard against rapid `Ctrl+Shift+L` double-presses on desktop.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **211/211 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `npm run build`, and `TAURI_ENV_PLATFORM=windows npm run build:web` all succeeded cleanly.
  - Live `playwright-cli` verification (`1440×900` & `390×844`) verified the direct 1-click `Import playlist by link` sidebar button opening **Import from Spotify**, `Escape` dismissal, TopBar search + `Clear` + `Explore` button, Profile dropdown (`Import by link`, `Import CSV`, `Labs`, `Settings`), and clean mobile responsiveness; `.playwright-cli/` cleaned up.

## 42. Non-Activating MiniPlayer Focus Guard, Compact HUD, Like & Volume Controls (2026-12-25)
- **Root Cause**: Clicking controls on the detached always-on-top MiniPlayer (`src-tauri/src/lib.rs`) activated its WebView2/HWND window (`WS_EX_NOACTIVATE` wasn't set and `.focused(false)` wasn't enforced with Win32 `WM_MOUSEACTIVATE`), stealing Windows foreground focus from the user's browser, app, or fullscreen game so they had to click back into their app after every play/pause/skip/like.
- **Zero-Focus-Steal Windows Overlay Guard (`src-tauri/src/miniplayer_win.rs`, `src-tauri/src/lib.rs`, `src/services/desktopMiniPlayerService.ts`, `src/components/DetachedMiniPlayerWindow.tsx`)**:
  - Created `src-tauri/src/miniplayer_win.rs` using zero new Cargo dependencies (`user32` / `kernel32` FFI on `#[cfg(all(desktop, target_os = "windows"))]`, no-op stubs on macOS/Linux):
    - Applies `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` (and clears `WS_EX_APPWINDOW`) with `SWP_FRAMECHANGED | SWP_NOACTIVATE`.
    - Subclasses `GWLP_WNDPROC` to capture the active root HWND into `LAST_RETURN_HWND` before returning `MA_NOACTIVATE` on `WM_MOUSEACTIVATE`, cleanly restoring the original window procedure on `WM_DESTROY`.
    - Exposes `capture_mini_player_return_target`, `restore_mini_player_return_target`, and `resize_mini_player_window`, while `WindowEvent::Focused(true)` and pointer enter/down/up hooks immediately return focus to the previous app unless `"Show main Vesper window"` (`mark_allow_main_focus`) is clicked.
- **Enhanced MiniPlayer Controls & Compact HUD (`src/utils/lyricsMiniPlayer.ts`, `src/utils/desktopMiniPlayer.ts`, `src/components/MiniPlayer.tsx`, `src/App.tsx`)**:
  - Added a **Compact Player HUD (`player`)** tab alongside `Lyrics` and `Queue` (`COMPACT_MINI_HEIGHT = 176`, `MIN_MINI_HEIGHT = 148`, `switchMiniPlayerTabWithResize` preserving `savedHeight` across mode switches and calling `resize_mini_player_window` on desktop).
  - Added **Heart (Like)** toggle synced with Vesper's Liked Songs library (`isLiked`, `toggle_like`), **Volume popover + Mute toggle** (`volume`, `muted`, `set_volume`, `toggle_mute`), **`-10` / `+10` second skip buttons**, clickable **remaining vs total time** (`formatRemainingTime`), and scrollable compact-mode Theme dropdown.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **212/212 passed** (including Compact HUD tab-resize preservation, `formatRemainingTime`, and `toggle_like` / `set_volume` / `toggle_mute` IPC validation).
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `npm run build`, and `TAURI_ENV_PLATFORM=windows npm run build:web` all passed cleanly.
  - Round 1 & Round 2 `playwright-cli` live verification (`1440×900`) caught and resolved volume popover horizontal edge overhang (`right-0 bottom-10` flush alignment) and Compact HUD theme dropdown height (`max-h-[128px] overflow-y-auto`), verified switching across `Lyrics` (`540px`) ↔ `Compact player` (`176px`) ↔ `Queue` (`540px`), Heart/Liked Songs live sync, remaining-time toggle, and zero app console errors; `.playwright-cli/` cleaned up.
- **Manual Follow-Up**: Rebuild the Windows desktop installer via `.github/workflows/release-windows.yml` to ship the new Rust changes in `src-tauri/src/miniplayer_win.rs` and `src-tauri/src/lib.rs` (`cargo` is unavailable in this Linux container).

## 43. Pure Black & Glassy TopBar Search Pill Fix + MiniPlayer Recheck (2026-12-25)
- **Root Cause**: `src/index.css` targeted `header input[type="text"]` in both Pure Black (`html[data-theme="black"]`) and Glassy (`html[data-theme="glassy"]`) themes. Because `TopBar.tsx` now wraps the Search icon, `<input>`, `⌘K`, divider, and Explore `"V"` button inside a single rounded pill `<form role="search">`, coloring only the inner `<input>` painted a sharp rectangle across the middle of the pill.
- **Fixes Applied**:
  - **`src/index.css`**:
    - Switched Pure Black and Glassy search overrides from `header input[type="text"]` to `header form[role="search"]` (with `:hover` and `:focus-within` states), matched the inactive TopBar `Home` button surface, and explicitly enforced `background: transparent` / `border-color: transparent` / `box-shadow: none` on `header form[role="search"] input[type="text"]`.
    - Added Pure Black autofill inset override (`#000000`) and included `#0c0c10`, `#111116`, and `#111118` container classes so Offline/Builder cards stay true OLED black.
  - **`src/components/MiniPlayer.tsx`**: Included `volumeMenuOpen` in `chromeVisible` so opening the volume popover on the Lyrics tab keeps transport chrome visible.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **212/212 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and `TAURI_ENV_PLATFORM=windows npm run build:web` all succeeded cleanly.
  - Live `playwright-cli` verification (`1440×900`) switched themes through Settings → Appearance (`Pure Black` and `Glassy`), confirmed seamless rounded search pill styling (`rgb(0, 0, 0)` / `rgba(255, 255, 255, 0.1)` parent with `rgba(0, 0, 0, 0)` inner input), verified MiniPlayer Compact HUD (`176px`), Heart/Liked Songs sync, Volume popover, and Theme dropdown, and cleaned up `.playwright-cli/`.

## 44. Spotify Canvas Clips Audit, Token/Protobuf Fixes & Source Switcher (2026-12-25)
- **Live Spotify Endpoint Audit**:
  - Verified live responses without storing or committing any user cookie: `CycloneAddons` and `xyloflake/spot-secrets-go` `secretDict.json` return `200 OK` (keys `59`, `60`, `61`; `ver 60` expired with `400`, `ver 61` and `59` return `200 OK`), `open.spotify.com/api/server-time` returns `200 OK`, `clienttoken.spotify.com/v1/clienttoken` returns `200 OK`, `api-partner.spotify.com/pathfinder/v2/query` persisted hashes for `canvas` and `searchTracks` return `200 OK` (with `canvas: null` for anonymous tokens — logged-in `SPOTIFY_SP_DC` is required for live non-archived tracks), and `canvaz.scdn.co` serves MP4 loops with `200 OK` and `Access-Control-Allow-Origin: *`.
  - Confirmed `SPOTIFY_SP_DC` is unset in this sandbox environment; never hardcode or commit user cookies in tracked files.
- **Fixes Applied**:
  - **`src/utils/canvasClip.ts`**:
    - Fixed `decodeSpotifyCanvasResponse(bytes, expectedTrackUri?)` to parse each `Canvas` protobuf message independently (keeping `url`, `uri`, and `track_uri` paired and matching `expectedTrackUri` when provided).
    - Added `'spotify_canvas'` to `TrackCanvasOverride.preferSource` (with validation in `loadAllCanvasOverrides` and priority handling in `resolveActiveCanvasSource` alongside `'apple_motion'`).
    - Added `getCanvasLookupCacheKey(trackKey, spotifyUri)` so late-resolved Spotify track URIs trigger fresh Canvas lookups.
  - **`src/services/canvasClipService.ts`**:
    - Bumped cache key to `vesper_canvas_lookup_cache_v7` and keyed both lookup cache and in-flight requests by `getCanvasLookupCacheKey(trackKey, spUri)`.
  - **`server.ts`**:
    - Upgraded `getSpotifyTotpSecrets()` with backup mirror (`xyloflake/spot-secrets-go`), tried newest secret versions sequentially on `400`, sent `totpServer`/`sTime`/`cTime` + `Origin`/`Referer`/`App-Platform: WebPlayer`, stripped accidental `sp_dc=` prefixes, and fingerprinted cached user tokens via SHA-256 (never logging or exposing the cookie/token).
    - Sent `client-token` and `App-Platform: WebPlayer` on `spclient.wg.spotify.com/canvaz-cache/v0/canvases`, passed `trackUri` into `decodeSpotifyCanvasResponse`, cleared `cachedSpotifyUserToken` on `401`, and scoped `canvasLookupCache` keys by auth state (`::sp` vs `::anon`).
    - Added anonymous Pathfinder URI resolution fallback when matching the keyless community Canvas archive (`123` tracks).
  - **`src/components/NowPlayingCanvasCard.tsx`**:
    - Added `track.spotifyUri` to the lookup effect dependency array, skipped `loopWindow` seek-clamping for `isSpotifyCanvasActive` so native Spotify Canvas loops play without stutter, added `onLoadedData` crossfade reveal, honored `prefs.pauseWhenTrackPaused`, and expanded the Clip options popover to switch across `Canvas` / `Motion art` / `Video` with a subtle active source caption.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **223/223 passed**.
  - Security scan confirmed zero hardcoded cookies or token logs.
  - `compile_applet` and `lint_applet` (`tsc --noEmit`) passed cleanly.
  - Live `/api/canvas/lookup` verified `Wide Open (Foreword)` (Spotify Canvas archive hit), `Switchblade` (URI-matched Spotify Canvas hit), and `Blinding Lights` (Apple Motion `tall` + Apple Video + Dailymotion HLS).
  - Live `playwright-cli` verification (`1440×900`) confirmed `Blinding Lights` by `The Weeknd` played tall Apple Motion (`310×414`, `readyState: 4`, `loop: true`), opened Clip options (`Source: Motion art`), switched to `Video` (`Source: Music video`, `Hook` / `Chorus`, `Reset`), and cleaned up `.playwright-cli/`.
- **User Action Required**: Set `SPOTIFY_SP_DC` in the backend runtime Secrets / environment variables (and rotate the cookie pasted in chat) and restart/redeploy the server to enable live official Spotify Canvas loops for non-archived tracks.

## 45. Canvas Clips Working on Static Web & Tauri Desktop (2026-12-25)

- **Root Cause**: `https://vesper.ds-yukas.workers.dev/api/canvas/lookup` serves the static SPA `index.html` (`200 text/html`), causing `canvasClipService.ts` to bail out and return `null` (`Source: Animated cover`) on both static web hosting and Tauri desktop (which defaults `DEFAULT_DESKTOP_API_BASE_URL` to that host).
- **Fixes Applied**:
  - **`src/utils/canvasClip.ts`**: Added `extractAppleAlbumIdAndCountry`, `extractYouTubeIdFromPipedUrl`, `parsePipedCanvasCandidates`, and `pickDirectArchiveAmbientLoop`.
  - **`src-tauri/src/desktop_canvas.rs` & `src-tauri/src/lib.rs`**: Added zero-dependency `#[cfg(desktop)]` `desktop_canvas_public_fetch` IPC command with strict HTTPS allowlists (`music.apple.com` and `amp-api.music.apple.com`) so Tauri desktop fetches official Apple Music Motion Artwork (`3:4` tall HLS loops) and music-video pages without a backend server.
  - **`src/services/desktopCanvasService.ts`**: Added typed wrapper around `desktop_canvas_public_fetch` with token/album caching and HTML fallback.
  - **`src/services/canvasClipService.ts`**: Bumped cache key to `vesper_canvas_lookup_cache_v8`, marked backend unavailable (`setBackendApiAvailable(false)`) when `/api/canvas/lookup` returns non-JSON (`text/html`), added `forceRefresh`, and added direct keyless client fallback combining Spotify Canvas archive (`raw.githubusercontent.com/kywagaha/spotify-canvases`), Tauri desktop Apple Motion, multi-storefront iTunes Music Videos (`US`/`GB`, then `FR`/`DE`), Piped official MV search (`api.piped.private.coffee`), and direct `archive.org` ambient loops.
  - **`server.ts`**: Added `GB`/`SE` storefront fallback to `lookupAppleMotionArtwork` when `US` returns zero matching albums.
  - **`src/components/NowPlayingCanvasCard.tsx`**: Showed `Finding clip...` while lookup is in progress and added a `Retry` button when falling back to `Source: Animated cover`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **224/224 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and `TAURI_ENV_PLATFORM=windows npm run build:web` passed.
  - Live `playwright-cli` verification confirmed direct Chromium decoding for Apple `.m4v` (`853×480`, `readyState: 4`), Spotify Canvas `.cnvs.mp4` (`720×1280`, `readyState: 4`), and `archive.org` ambient `.mp4` (`320×240`, `readyState: 3`).
  - Simulated static SPA host (`**/api/canvas/lookup*` returning `200 text/html`) playing `Habibi` by `Ricky Rich, ARAM Mafia`: resolved `apple_video` (`1920×1080`, `readyState: 4`, `data-canvas-clip-ready="true"`, `Source: Music video`).
- **Notes**: Rebuild the Windows desktop installer via GitHub Actions to pick up the new `desktop_canvas_public_fetch` Rust command; set `SPOTIFY_SP_DC` in a backend runtime to enable live non-archived official Spotify Canvases.

## 46. Faster Clip Resolution, Stuck "Finding clip..." Fix & Responsive Popover (2026-12-25)

- **Root Causes**:
  - Direct client/desktop lookups waited sequentially/unbounded for all upstreams (`9s` server timeout + un-capped direct fallback + sequential desktop Apple Motion country checks), leaving the popover stuck on `Finding clip...` on slow or static-SPA connections.
  - React StrictMode / concurrent callers on the same lookup key could drop early hits, and mid-track `spotifyUri` updates reset `lookupDone` back to `Finding clip...`.
  - Direct client fallback skipped attaching an `archive.org` ambient MP4 backup when YouTube MV candidates existed, causing blocked/stalled YouTube embeds to fall back to static artwork instead of playing a native looping clip.
  - Clip options popover used fixed `w-[216px] right-3`, which crowded/clipped the left edge on narrow right-panel widths (~220px cards).
- **Fixes Applied**:
  - **`src/services/canvasClipService.ts`**: Tightened timeouts (`CANVAS_FETCH_TIMEOUT_MS = 4_200`, `DIRECT_LOOKUP_CAP_MS = 4_800`, `ITUNES_STOREFRONT_TIMEOUT_MS = 2_400`, `PIPED_SEARCH_TIMEOUT_MS = 2_600`, `SPOTIFY_ARCHIVE_TIMEOUT_MS = 3_200`), parallelized desktop Apple Motion `US`/`GB` searches with per-IPC timeouts, added `warmSpotifyCanvasArchive()`, broadcast progressive `onPartial` hits via `inFlightPartialListeners` so concurrent/StrictMode mounts stream the first available clip immediately, recovered backend availability on JSON `200` responses, bypassed stale `inFlight` entries on `forceRefresh`, and always attached a direct `archive.org` ambient MP4 backup whenever no direct studio video stream (`spotifyCanvasUrl`/`appleMotionUrl`/`appleVideoUrl`) resolved.
  - **`server.ts`**: Tightened page/search scrape timeouts in `lookupAppleMusicVideoPreview` (`1.9s`/`2.0s`), capped all 4 upstream providers (`2.4s–3.2s`), and added a `650ms` grace window after the first fast studio hit (`spotifyCanvas`/`appleMotion`/`appleVideo`) so cold lookups return quickly instead of stalling on slower fallbacks.
  - **`src/components/NowPlayingCanvasCard.tsx`**: Preloaded the Spotify Canvas archive on mount, wired progressive `onPartial` updates, added a `6s` UI safety timeout so `Finding clip...` can never hang indefinitely, preserved already-playing clips during mid-track `spotifyUri` updates, added a subtle pulsing dot beside `Finding clip...`, and changed the popover container to `left-3 right-3 z-20 ml-auto max-w-[236px]` (`data-testid="canvas-options-popover"`) so it never clips on narrow sidebars.
  - **`src/utils/logic.test.ts`**: Added test #225 covering progressive `onPartial` delivery across aborted/concurrent callers and backend availability recovery.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **225/225 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and `TAURI_ENV_PLATFORM=windows npm run build:web` passed.
  - Cold server benchmark (`/api/canvas/lookup`): `Whisper My Name` **1389ms** (`sp=true`, `av=true`, `yt=6`), `Last Christmas` **1980ms** (`sp=true`, `av=true`, `dm=true`, `yt=6`), `Habibi` **2235ms** (`av=true`, `dm=true`), `IMITADORA FUNK (Slowed)` **1329ms** (`sp=true`, `yt=6`).
  - Live `playwright-cli` verification:
    - With backend (`1440×900`): `Whisper My Name (Drake)` played official Spotify Canvas (`1080×1920`, `readyState: 4`, `canvaz.scdn.co`) in **2.3s** from empty cache; popover gaps `23px` left / `12px` right.
    - Narrow right panel (`252px` aside / `~220px` card): popover fit cleanly with equal side margins and zero clipping.
    - Simulated static SPA (`200 text/html` on `/api/canvas/lookup`): `Whisper My Name (Drake)` resolved and played native `archive.org` ambient MP4 (`320×240`, `readyState: 4`, `data-canvas-clip-ready="true"`, `Source: Ambient loop`) in **5.5s** with no stuck `Finding clip...`.
    - Removed `.playwright-cli/`.

## 47. Hedged Lookup Racing, Sync Cache Peek & Same-Song Clip Continuity (2026-12-25)

- **Root Causes**:
  - Preview→full-track upgrades (`sp-*` → `yt-*` via `fullTrackResolverService.mergeResolvedFullTrack`) changed `track.id` for the same song, causing `NowPlayingCanvasCard` to clear `lookup`, close the popover, and reset to `Finding clip...`.
  - Cached clips were not hydrated synchronously on mount/track change, causing a brief `Finding clip...` flash on repeat plays.
  - Imported Spotify tracks in playlists (e.g., `Deaduo`) could carry a re-issue/mismatched `spotifyUri` that missed `fetchSpotifyCanvasForUri` without falling back to Pathfinder search.
  - Slow or stalled backends delayed direct keyless search until the full backend timeout elapsed, and a follow-up degraded response could overwrite an already-active rich clip.
- **Fixes Applied**:
  - **`src/services/canvasClipService.ts`**: Tightened timeouts (`CANVAS_FETCH_TIMEOUT_MS = 3_500`, `SERVER_HEDGE_DELAY_MS = 1_100`, `DIRECT_PROVIDER_TIMEOUT_MS = 2_400`, `DIRECT_LOOKUP_CAP_MS = 2_800`, `SPOTIFY_ARCHIVE_TIMEOUT_MS = 2_400`, `ITUNES_STOREFRONT_TIMEOUT_MS = 2_000`, `PIPED_SEARCH_TIMEOUT_MS = 2_000`), exported synchronous `peekCachedCanvasLookup(track)`, and added hedged parallel racing after `1.1s` so slow backends never stall clip resolution.
  - **`server.ts`**: Added Pathfinder `title + artist` fallback inside `lookupSpotifyCanvas` when an explicit `spotifyUri` misses `fetchSpotifyCanvasForUri`, and tightened `ytHardCap` from `3500ms` to `2500ms`.
  - **`src/components/NowPlayingCanvasCard.tsx`**: Hydrates cached lookups synchronously on mount and song switches via `peekCachedCanvasLookup(track)`, preserves active clip/popover across same-song (`artist::title`) ID/URI updates, skips redundant refetch when the same song already has a Spotify Canvas (unless retrying), prevents degraded results from overwriting an active rich clip, and lowered `uiSafetyTimer` from `6s` to `3.5s`.
  - **`src/utils/logic.test.ts`**: Added test #226 covering hedged parallel lookup racing and synchronous cache peek.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **226/226 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and `TAURI_ENV_PLATFORM=windows npm run build:web` passed.
  - Server mismatched-URI test (`/api/canvas/lookup`): **1358ms** with `sp: true, av: true, yt: 6, stock: true`.
  - Live `playwright-cli` verification across `Deaduo`:
    - `IMITADORA FUNK (Slowed)`: `spotify_canvas` (`1080×1180`, `readyState: 4`) in **578ms**.
    - `Whisper My Name` (Drake): `spotify_canvas` (`1080×1920`, `readyState: 4`, `Source: Spotify Canvas`, `Canvas | Video` toggle) in **392ms–1027ms**.
    - `Last Christmas` (Wham!): `spotify_canvas` (`720×1280`, `readyState: 4`) in **846ms**.
    - `Habibi` (Ricky Rich): `apple_video` (`853×480`, `readyState: 4`) in **731ms**.
    - `Habiba` (Theodora): `youtube_clip` in **746ms** (also fell back cleanly to `stock_mp4` ambient loop).
    - `N#22` (HINATAX): `stock_mp4` (`320×240`, `readyState: 4`) in **748ms**.
    - Stalled backend (`/api/canvas/lookup` hung) + static SPA (`200 text/html`): resolved and played `archive.org` ambient MP4 (`readyState: 4`, `Source: Ambient loop`) with no stuck `Finding clip...`.
- **Notes**: Rebuild the Windows desktop installer via GitHub Actions to pick up these frontend fixes in the installed desktop app. Upstream note: `itunes.apple.com/search` occasionally returns `403` rate limits (without CORS header on `403`), which the client handles silently; `archive.org/download/4_SLOWBEATS/013_512kb.mp4` fallback frames contain baked-in `"slowbeats three"` text when no studio clip exists.

## 48. Artist Page Release/Metadata Polish & Generated Mix / Radio Track-Order Lock (2026-12-25)

- **Root Causes**:
  - **Artist Page**:
    - Store suffixes (`- Single`, `- EP`) caused release titles such as `Blast Off / Lamb Truck - Single` to truncate awkwardly (`Blast Off / Lamb Truck - Si...`) and split duplicates when merged across catalogs.
    - Deezer `/search/*` endpoints omit `release_date`, leaving YouTube-winning deduped artist tracks without years or album links when iTunes rate-limits, and selected release panels could inherit mismatched track years.
    - When `RightPanel` was open at `1440px`, the hero title column lacked `min-w-0 flex-1`, causing the `Latest Release` spotlight card and `← Back` header row to clip/overflow horizontally.
  - **Generated Mixes & Recommended Stations**:
    - Async mix expansion in `mixExpanderService.pushIncoming` re-passed `[...existing, ...incoming]` through `enforceDiversityOrder(..., { seedKey })` whose `jitterTier()` re-scored all tracks from index `0` on every arriving batch, visibly scrambling track order (`1 → 2 → 4 → 3 → 8 → 7 → 6`) and breaking sequential `queueIds` sync.
    - Secondary peer artist fetches in Phase 1 raced ahead of the primary station artist when expanding an empty station, and `PlaylistView` toolbar text (`Updating X/50`) shifted action buttons horizontally.
- **Fixes Applied**:
  - **`server.ts` & `src/services/deezerService.ts`**: Added `releaseDate` extraction to `mapDeezerTrack`/`mapDeezerAlbum` and `GET /api/deezer/artist/catalog` (resolving exact Deezer artist ID, `/artist/:id/top?limit=50`, and `/artist/:id/albums?limit=100` with full release dates), wired into `deezerService.fetchArtistCatalog`.
  - **`src/utils/artistMatch.ts` & `src/components/ArtistView.tsx`**: Exported `formatReleaseTitle`, `isSingleOrEpRelease`, and `enrichArtistTrackYearsAndAlbums`; normalized `- Single` / `- EP` suffixes while preferring dated entries; preferred canonical release year (`res.year ?? album.year ?? t.year`) inside selected releases; balanced row `+` action opacity (`md:opacity-40 md:group-hover:opacity-100`); and added `min-w-0 flex-1`, `break-words`, and bounded width (`w-[264px] xl:w-[288px]`) on the Artist hero + `Latest Release` card to eliminate horizontal overflow when `RightPanel` is open.
  - **`src/utils/discoveryEngine.ts`, `src/services/mixExpanderService.ts`, `src/App.tsx`, `src/components/PlaylistView.tsx`, & `src/components/DiscoveryShelves.tsx`**: Added `appendWithDiversitySpacing` and `lockExisting` append-only mode in `mergeAndDiversifyMixTracks` so indices `0..K-1` never move across async batches; bumped cache key to `vesper_curated_mix_cache_v6`; prioritized the lead seed artist first in `radio-station` Phase 1; synced expanded tail tracks smoothly to active playback `queueIds` in `App.tsx`; moved `Updating X/50` into the stats row in `PlaylistView`; added canonical mixed-case artist normalization (`setCanonicalArtistName`); and balanced `Recommended Stations` trio artwork proportions & title clearance in `DiscoveryShelves`.
  - **`src/utils/logic.test.ts`**: Added tests #227–229 covering locked append-only mix merging, distribution suffix normalization, and `filterAndDedupeArtistAlbums` + `enrichArtistTrackYearsAndAlbums`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **229/229 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), and `TAURI_ENV_PLATFORM=windows npm run build:web` passed after the final edit.
  - Live `playwright-cli` (`1440×900`):
    - Verified `The Weeknd Radio` fresh expansion from cleared cache held strict `prefixStable: true` across batches (`48 tracks → 50 tracks`), non-shifting toolbar buttons, and sequential `1 → 2 → 3` playback with smart shuffle off.
    - Verified `mikeeysmind` Artist page showed `Blast Off / Lamb Truck` (`2026 · 2 tracks`) cleanly with zero `- Single` truncation, matching `2026` inner track years (`Blast Off`, `Lamb Truck`), and `mainScrollW === mainClientW === 872` (`latestOverflowRight: false`, `backOverflowLeft: false`) with `RightPanel` open.
    - Cleaned up `.playwright-cli/` and `/tmp/mikeey_dz.jpg`.


## 49. Responsive Workspace Adaptation, Playlist UI Polish, & Skip Lag Elimination (2026-12-25)

- **Root Causes**:
  - **Responsive Layout**: Narrow windows (`~780px`) caused `TopBar` Explore pill / search bar overlaps, Sidebar crowding, and `RightPanel` clipping.
  - **Playlist & TrackList UI**: Playlist hero action pills lacked container wrapping (`@container/playlist`), causing wrapping clipping, and orphan trailing middots appeared on import badges.
  - **Skip Lag & Freezing**: Skipping tracks triggered full 10Hz re-renders across memoized views and track rows, synchronous localStorage writes, and uncoalesced YouTube player `loadVideoById` iframe churn.
- **Fixes Applied**:
  - **`src/utils/responsiveWorkspace.ts` & `src/App.tsx`**: Created pure layout solver `computeResponsiveWorkspaceLayout` protecting main content (`>= 440px`), auto-compacting sidebar to `72px` rail, and switching `RightPanel` to `'overlay'` drawer mode on narrow/tablet viewports; wired into `App.tsx` with requestAnimationFrame-coalesced window resize listeners.
  - **`src/components/TopBar.tsx`, `Sidebar.tsx`, `RightPanel.tsx`, `PlayerBar.tsx`**: Added `@container/topbar` and `@container/player` container queries and memoization wrappers.
  - **`src/components/PlaylistView.tsx` & `src/components/TrackTable.tsx`**: Extracted `TrackTableRow` wrapped in `React.memo` reading stable callback references via `handlersRef`, eliminating 100+ row re-renders on track switches.
  - **`src/services/youtubePlayerService.ts` & `src/components/NowPlayingCanvasCard.tsx`**: Added rapid consecutive load request coalescing (`150ms` window) and `150ms` delay on uncached canvas lookups.
  - **`src/utils/logic.test.ts`**: Added tests #230–233 verifying responsive workspace layout computation across mobile (`390px`), narrow desktop (`780px`), medium desktop (`960px`), and wide desktop (`1440px`).
- **Verification**:
  - Unit tests: **233/233 passed**.
  - `compile_applet`, `lint_applet`, and web production build passed successfully.
  - Live Playwright browser verification (`1440×900` & `780×720` viewports): confirmed zero overlap/clipping, clean reflow, and lag-free rapid track skipping.

## 50. Spotify Canvas Playback Recovery, Auth Diagnostics & HD Clip Polish (2026-12-25)

- **Root Causes**:
  - **Frozen/Static Clip State**: `<video>` revealed clips (`clipReady = true`) on `onLoadedData`/`onCanPlay` even while paused/blocked instead of waiting for `onPlaying`, lacked manual loop/autoplay-block recovery listeners, and called seeks inside `onLoadedMetadata`/`onTimeUpdate` on range-sensitive `archive.org` ambient loops.
  - **Low-Quality Apple Motion & Stale Cache**: `hls.js` used `capLevelToPlayerSize: true` (selecting soft `408×408` streams), Apple poster regexes left literal `{w}x{h}bb.jpg` un-interpolated, `013_512kb.mp4` contained baked-in `"slowbeats three"` text, and ambient-only fallback lookups cached for 12h instead of refreshing in the background.
  - **Spotify Canvas Server Pipeline**: The iOS protobuf `spclient.wg.spotify.com/canvaz-cache/v0/canvases` call sent a contradictory `'App-Platform': 'WebPlayer'` header; TOTP exchange didn't retry alternate versions on `400`/`403` or fall back from `reason=init` to `reason=transport` when `sp_dc` yielded `isAnonymous: true`; `spotifyCanvasPromise` timed out at `2600ms` (too tight for cold auth); `/api/canvas/lookup` emitted non-canvas URIs under `spotifyCanvasUri` and omitted `spotifyAuthActive`; and `/api/providers/status` didn't expose non-secret Canvas auth diagnostics.
- **Fixes Applied**:
  - **`/src/utils/canvasClip.ts`**: Added `spotifyAuthActive?: boolean` (preserved in `validateCachedCanvasLookup`), expanded `SPOTIFY_CANVAS_MP4_RE` to allow `canvaz.spotifycdn.com`, fixed Apple poster `{w}x{h}bb.(?:{f}|jpg|png|webp)` replacement, removed watermarked `013_512kb.mp4` from `ARCHIVE_SLOWBEATS_LOOPS`, and added `isLowQualityCachedCanvasLookup`.
  - **`/src/services/canvasClipService.ts`**: Bumped `CANVAS_CACHE_KEY` to `vesper_canvas_lookup_cache_v9`, raised `CANVAS_FETCH_TIMEOUT_MS` to `5_000`, and propagated `spotifyAuthActive`.
  - **`/src/components/NowPlayingCanvasCard.tsx`**: Added `clipPlaying` state + `data-canvas-clip-playing` attribute, revealed active clips on `onPlaying` with `onPause`/`onEnded` restart loops and `pointerdown`/`keydown` autoplay-block recovery, removed seeks on `stock_mp4`, switched `hls.js` to `capLevelToPlayerSize: false` / `capLevelOnFPSDrop: true` (`maxBufferLength: 10`, `maxMaxBufferLength: 20`), refreshed ambient-only cache hits in the background, raised UI lookup safety timeout to `5_200`, and enabled popover Retry for `artwork` and `stock_mp4`.
  - **`/server.ts`**: Removed `'App-Platform': 'WebPlayer'` from the iOS protobuf `spclient` call, added non-secret `spotifyCanvasLastErrorKind` surfaced on `GET /api/providers/status` (`spotifyCanvasConfigured`, `spotifyCanvasTokenOk`, `spotifyCanvasStatus`), added TOTP version retry + `reason=transport` fallback + Chrome 131 User-Agent, added non-blocking startup warm-up (`.unref()`), raised authenticated `spotifyCanvasPromise` cap to `4000ms`, gated `spotifyCanvasUri` to `spotify:canvas:` URIs, emitted `spotifyAuthActive`, and replaced `013_512kb.mp4` with `015_512kb.mp4` in pre-warm.
  - **`/src/utils/logic.test.ts`**: Added tests #234–235 covering `canvaz.spotifycdn.com`, Apple poster `.jpg` normalization, `013_512kb.mp4` exclusion, `spotifyAuthActive` cache preservation, and `isLowQualityCachedCanvasLookup`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **235/235 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed.
  - Live `curl` checks after `restart_dev_server`:
    - `/api/providers/status` returned `spotifyCanvasConfigured: false`, `spotifyCanvasTokenOk: false`, `spotifyCanvasStatus: "missing_secret"` (no secret exposed).
    - `/api/canvas/lookup?title=Blinding%20Lights&artist=The%20Weeknd` returned Apple MV `720w.h264lc.U.p.m4v` with normalized `1776x918mv.jpg` poster URL and `spotifyAuthActive: false`.
    - `/api/canvas/lookup?title=bad%20guy&artist=Billie%20Eilish` returned keyless `canvaz.scdn.co` `.cnvs.mp4` with no bogus `spotifyCanvasUri`.
  - Live `playwright-cli` (`1440×900`):
    - `Daily Mix 01` (`Can't Feel My Face` — The Weeknd): `apple_video` `853×480`, `clipReady: "true"`, `clipPlaying: "true"`, `paused: false`, `readyState: 4`, `currentTime` advanced `7.24s → 9.446s` in 2.2s, `cacheKeys: ["vesper_canvas_lookup_cache_v9"]`.
    - Search → `bad guy` (Billie Eilish): live `canvaz.scdn.co` `.cnvs.mp4` `720×1280` vertical Spotify Canvas, `clipReady: "true"`, `clipPlaying: "true"`, `paused: false`, `readyState: 4`, `currentTime` advanced `0.222s → 2.426s` in 2.2s.
    - Cleaned up `.playwright-cli/`.
- **Live `SPOTIFY_SP_DC` Recheck & Additional Fixes Applied (Same Day)**:
  - `SPOTIFY_SP_DC` is now active in the running backend (`/api/providers/status` returns `spotifyCanvasConfigured: true`, `spotifyCanvasTokenOk: true`, `spotifyCanvasStatus: "none"`).
  - **Race Bug Fixed (`server.ts`)**: Previously `maybeScheduleGrace()` fired a `650ms` abort timer as soon as Apple Music returned faster than Spotify, cutting off live authenticated `spclient` Canvas lookups. When `hasSpotifyAuth` is `true`, the server now waits for `spotifyCanvasPromise` to settle before scheduling the `650ms` grace timer.
  - **Batched `spclient` Lookup (`server.ts` & `src/utils/canvasClip.ts`)**: Expanded Pathfinder track search from `limit: 5` / `2` URIs to `limit: 8` / `4` URIs, updated `decodeSpotifyCanvasResponse` to accept priority-ordered URI arrays, and batched all candidate editions into a single `spclient` protobuf POST (dropping latencies ~20–38%: `BLUE LOVE` `1035ms → 643ms`, `GOLDWING` `1086ms → 778ms`, `Last Christmas` `1112ms → 890ms`).
  - **Stale Cache Upgrade Fixed (`src/services/canvasClipService.ts` & `src/components/NowPlayingCanvasCard.tsx`)**: Previously `lookupTrackCanvasClips` returned cached hits immediately even when `NowPlayingCanvasCard` requested a refresh (unless `forceRefresh: true`). Added `backgroundRefresh` option plus session-level `knownServerSpotifyAuthActive` / `shouldRefreshCachedCanvasForSpotifyAuth` so ambient-only or pre-auth cached entries seamlessly upgrade in the background once live Spotify auth is active without flashing `"Finding clip..."`.
  - **Unit Tests**: Added test **#236** covering priority-ordered batched `decodeSpotifyCanvasResponse`; **`236/236` tests passed**, `compile_applet`, `lint_applet` (`tsc --noEmit`), and all 3 platform builds (`windows`, `android`, `web`) succeeded.
  - **Live Verified Spotify Canvases (`canvaz.scdn.co` `720×1280` vertical)**: `GOLDWING`, `Therefore I Am`, `thank u, next`, `drivers license`, `DIPLOMATICO` (`ElGrandeToto`), `BLUE LOVE` (`ElGrandeToto`), `Last Christmas` (`Wham!`), `Whisper My Name` (`Drake`), `Levitating` (`Dua Lipa`). Confirmed via live `spclient` lookup (even after waiting full settlement across up to 4 editions) that `Blinding Lights`, `Can't Feel My Face`, `Starboy`, and `Save Your Tears` return no Spotify Canvas and cleanly fall back to Apple Motion / Apple Music Video.
  - **Live Browser Verification**: `playwright-cli` (`1440×900`) confirmed `GOLDWING`, `DIPLOMATICO`, and `BLUE LOVE` rendered crisp `720×1280` vertical Spotify Canvas clips with `clipReady: "true"`, `clipPlaying: "true"`, `paused: false`, `readyState: 4`, and smoothly advancing `currentTime` (`0.292s → 2.096s`, `3.872s → 5.877s`, `3.999s → 6.004s`). Cleaned up `.playwright-cli/`.
- **Important Setup & Security Notes**:
  - Keep `SPOTIFY_SP_DC` strictly in server-side `process.env.SPOTIFY_SP_DC` (never commit it or place it in `.env.example`/frontend code). If the cookie was previously shared in chat, still rotate it when convenient.
  - Desktop Tauri builds default `VITE_API_BASE_URL` to Cloudflare static assets (`https://vesper.ds-yukas.workers.dev`); live authenticated Spotify Canvas requires pointing `VITE_API_BASE_URL` at a running Express (`server.ts`) backend with `SPOTIFY_SP_DC` set server-side.
  - Minor pre-existing observation (not modified in this task): searching `"bad guy Billie Eilish"` or `"Last Christmas Wham"` can rank a cover/30s preview as the Top Result card above the original artist release.

## 51. Canvas `"Finding clip..."` Root-Cause Investigation & Hardening
- **Root Causes Diagnosed**:
  1. **Static SPA Host Gap (Desktop / Hosted Web)**: `https://vesper.ds-yukas.workers.dev` returns `200 text/html` for `/api/canvas/lookup` and `/api/providers/status` (no Express backend / no `SPOTIFY_SP_DC`), so desktop Tauri builds fall back to `lookupTrackCanvasClipsDirectClient`.
  2. **Cold Desktop Apple Motion Token Timeout**: `getDesktopAppleDevToken()` performed two sequential `curl.exe` calls inside the `2800ms` direct cap without pre-warming, deduplication, or failure cooldown.
  3. **Express Rate-Limit Starvation**: Playing `Daily Mix 01` triggered burst metadata/artwork enrichment calls that exhausted shared `generalApiLimiter` (`240 req/min`), causing HTTP `429` risk for `/api/canvas/lookup`.
  4. **Mid-Flight Lookup Resets**: `NowPlayingCanvasCard` keyed its lookup `useEffect` on `trackKey` and `track.spotifyUri`, which could abort an active lookup and reset the `"Finding clip..."` safety timer when a track upgraded (`sp-* -> yt-*`) for the same `songIdentity`.
  5. **Single-Word Substring False Positive**: `rankAppleAlbumUrls` allowed `"Angel"` (The Weeknd, *Beauty Behind The Madness*) to match `"Every Angel Is Terrifying"` (*Dawn FM*). Also confirmed via live `SPOTIFY_SP_DC` backend + Apple Music `amp-api` that *Beauty Behind The Madness* genuinely has 0/14 Spotify Canvases and no Apple Motion Art (only official H.264 Music Video previews); *After Hours*, *Dawn FM*, and *Hurry Up Tomorrow* do have 3:4 tall Apple Motion Art.
- **Fixes Applied**:
  - **`/src/utils/canvasClip.ts`**: Tightened `rankAppleAlbumUrls` tokenized matching and rejected 1-word title matches against 3+-word tracks (removed redundant duplicate `if` check).
  - **`/src/services/desktopCanvasService.ts`**: Added `appleDevTokenInFlight` deduplication, 60s negative cooldown, and exported `warmDesktopAppleMotionToken()`.
  - **`/src/services/canvasClipService.ts`**: Pre-warmed `warmDesktopAppleMotionToken()` inside `warmSpotifyCanvasArchive()`, and threaded an `AbortSignal` into `fetchJsonDirect` so timed-out direct lookups abort cleanly at `DIRECT_LOOKUP_CAP_MS`.
  - **`/src/components/NowPlayingCanvasCard.tsx`**: Keyed lookup `useEffect` on `songIdentity` (reading latest `track` via `trackRef`), added one silent background Spotify URI upgrade without flashing `"Finding clip..."`, and tightened `uiSafetyTimer` from `5_200ms` to `3_800ms`.
  - **`/server.ts`**: Added dedicated `canvasLookupLimiter` (`120 req/min`) for `/api/canvas/lookup` and routed `/api/canvas/ambient-loop/*` and `/api/canvas/hls-proxy` to `audioStreamLimiter`.
  - **`/src/utils/logic.test.ts`**: Added test **#237** verifying single-word false-positive rejection in `rankAppleAlbumUrls` and fast static-SPA `200 text/html` recovery in `lookupTrackCanvasClips`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **237/237 passed**.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed.
  - Live API checks after `restart_dev_server`: `Angel` (*Beauty Behind The Madness*) returned `am: false, av: true, ytCount: 6` (fixed false match); `Blinding Lights` (*After Hours*) returned `am: true (tall), av: true, dm: true`; `Anti-Hero` (*Midnights*) returned `spCanvas: true, am: true (tall)`.
  - Live `playwright-cli` (`1440×900`, 0 console errors):
    - Live backend (`Daily Mix 01` → `GOLDWING`): **`total429s: 0`**, `/api/canvas/lookup` returned `200 application/json`, transitioned to `source: "spotify_canvas"`, `ready: "true"`, `playing: "true"`, `currentTime` advanced `0.2s → 2.22s`.
    - Simulated static SPA (`200 text/html` on `/api/canvas/lookup`, `Daily Mix 01` → `Can't Feel My Face`): transitioned cleanly to `source: "apple_video"`, `ready: "true"`, `playing: "true"`, `currentTime` advanced `7.02s → 7.93s`, popover displayed `Clip | Motion | Cover`, `Source: Music video`, `Hook | Chorus`, `Upload clip`.
    - Visually inspected both screenshots before deleting `.playwright-cli/`.




## 52. Private Owner Dashboard & Enhanced Playlist Logic
- **Owner Dashboard (Strictly Gated & Hidden from Non-Owners)**:
  - **Allowlist**: Verified Firebase Auth emails strictly restricted to `fykemy7685@gmail.com` and `kariboroto338@gmail.com` (`emailVerified === true` required in both client and `firestore.rules`). Zero dashboard links, emails, or UI elements render for guests or non-owner accounts; route `'owner'` is never persisted in `workspaceState.ts`, redirects to Home when unauthorized, and lazy-loads as a separate Vite chunk (`OwnerDashboardView`).
  - **New Files**:
    - `/src/utils/ownerAccess.ts`: `APP_OWNER_EMAILS`, `isVerifiedAppOwner`, `sanitizeGlobalAppConfig`, `buildOwnerAuditLogPayload`.
    - `/src/services/ownerDashboardService.ts`: bounded Firestore reads (`limit`), `handleFirestoreError`, community moderation (`hide`/`restore`/`delete`), `appConfig/global` read/write, immutable `ownerAuditLogs` creation/listing, and `/api/providers/status` diagnostics.
    - `/src/components/OwnerDashboardView.tsx`: 5-tab obsidian/crimson dashboard (**Overview**, **Community** moderation with search/filter/inline delete confirm, **Controls** for global announcement banner & feature flags, **Playlist Health** scanner with 1-click Repair/Repair All, and **Audit Log**).
  - **Blueprint & Security Rules**:
    - Added `AppConfig` (`/appConfig/{configId}`) and `OwnerAuditLog` (`/ownerAuditLogs/{logId}`) to `/firebase-blueprint.json` and `/firestore.rules`.
    - Added `isAppOwner()` helper (checks `isEmailVerified()` + lowercased email allowlist) and granted owner moderation permissions on `/publicPlaylists/{publicId}` (+ `/tracks/{trackId}`).
    - `npx eslint firestore.rules` passed with zero errors/warnings.
    - **Pending manual deploy**: Both `DeployRules` RPC and `deploy_firebase` returned `The caller does not have permission` in this environment — deploy the updated `/firestore.rules` from the Firebase Console or an owner-authorized CLI session.
- **Enhanced Playlist Logic**:
  - Added `/src/utils/playlistLogic.ts`: `createSafePlaylistId`, `dedupePlaylistTrackIds`, `computePlaylistHealth`, `sanitizeAndRepairPlaylist`, `sortPlaylistTrackIds`, `createDuplicatePlaylistName`, `duplicatePlaylistRecord`, `removeTrackAtIndex`, and `restoreTrackAtIndex`.
  - Fixed React StrictMode/state bugs in `/src/App.tsx`:
    - `handleCreatePlaylist`: collision-safe ID, deduplicated/clamped track IDs, trimmed metadata.
    - `handleAddToPlaylist` & `handleAddTracksToPlaylist`: compute duplicate/added/skipped counts outside `setPlaylists` updaters + enforce `BLUEPRINT_LIMITS.playlistTrackIdsMax`.
    - `handleRemovePlaylistTrack`: updates `updatedAt` and shows an Undo toast restoring the track at its exact original index.
    - `handleCheckPlaylistUpdates`: switched to per-playlist `syncingPlaylistIdsRef` Set lock + deleted-playlist guard.
  - Added **Duplicate playlist**, **Sort tracks** (Title, Artist, Shortest, Longest, Newest, Most played), and **Clean missing refs** (counted against `trackById`, ignoring blocked/hidden tracks) in `/src/components/PlaylistView.tsx`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **239/239 passed** (new tests #238–239).
  - `npx eslint firestore.rules`: exited 0 with no issues.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed.
  - Live `playwright-cli` (`1440×900`, 0 console errors/warnings): confirmed guest Profile menu shows zero trace of Owner Dashboard, verified overflow menu displays `Duplicate playlist` + `Sort tracks`, and confirmed duplicating `Daily Mix 01` created `Daily Mix 01 (Copy)` with 50 tracks and toast feedback. Inspected screenshots and removed `.playwright-cli/`.

## 53. Pure Black Spotlight, Compact & PlayerBar Drag, Owner Darbe Flair, and Clean Short Share Links
- **Pure Black (`data-theme="black"`) Spotlight Card Fix (`/src/components/HomeView.tsx`, `/src/index.css`)**:
  - Removed the ambient reddish glow bleed (`.vesper-spotlight-bleed` hidden on Pure Black) and forced `.vesper-spotlight-card` background to true `#000000` with a subtle `rgba(255, 255, 255, 0.08)` bottom hairline border when `data-theme="black"` is active, leaving Obsidian and other themes unchanged.
- **Compact Sidebar Playlist Drag & PlayerBar Track Drag (`/src/components/Sidebar.tsx`, `/src/components/PlayerBar.tsx`, `/src/components/Artwork.tsx`, `/src/components/ResilientCoverImg.tsx`, `/src/utils/pointerDrag.ts`)**:
  - Disabled native HTML5 `draggable` on nested artwork `<img>` and drag handles inside compact sidebar tiles and PlayerBar artwork/track info so the browser never hijacks custom pointer drags.
  - Added pointer-drag support (`startPointerDragCandidate` + `shouldSuppressClickAfterDrag`) on the currently playing track in `PlayerBar` so users can drag it onto any expanded or collapsed sidebar playlist, Liked Songs, or Offline drop zone without triggering fullscreen lyrics on release.
- **Special Verified Owner Flair on Published `Darbe` Playlists (`/firebase-blueprint.json`, `/firestore.rules`, `/src/utils/communityPlaylist.ts`, `/src/services/communityPlaylistService.ts`, `/src/components/DiscoveryShelves.tsx`, `/src/components/PlaylistView.tsx`, `/src/components/CommunityPublishModal.tsx`)**:
  - Added non-PII `ownerBadge: 'owner' | ''` to `PublicPlaylist` (strictly validated in `firestore.rules` via `isAppOwner()` against `fykemy7685@gmail.com` and `kariboroto338@gmail.com` with `emailVerified == true`), with automatic client fallback retrying without `ownerBadge` if remote `firestore.rules` have not yet been deployed.
  - Rendered a gold-crimson ring and `"Official"` Crown badge on `Darbe` cards, community playlist headers, and the Community Publish modal preview for verified app owners.
- **Clean Short Share & Invite URLs (100% Backward Compatible)**:
  - Switched generated links to short root paths across `/src/utils/playlistShare.ts`, `/src/utils/collabPlaylist.ts`, `/src/utils/listenAlong.ts`, and `/src/utils/partySync.ts`: tracks `/t/<code>`, playlists `/p/<code>`, collab `/c/<code>`, listen-along `/l/<code>`, party `/j/<code>`, plus clean origin root `/#st=` / `/#sp=` for inline fallback hashes via `buildHashShareUrl`.
  - Preserved full backward-compatible parsing in `extract*FromLocation` / `extract*FromPath` for all legacy query/path links (`?sharedTrack=`, `?sharedPlaylist=`, `?playlistShare=`, `/shared-playlist/`, `?collab=`, `/collab/`, `?la=`, `/listen/`, `?party=`, `/party/`).
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **240/240 passed** (including new tests covering `buildPublicPlaylistPayload({ ..., isAppOwner })`, `isOfficialOwnerCommunityDoc`, clean short share/invite paths, legacy URL compatibility, and stale-path clearing on inline hashes).
  - `npx eslint firestore.rules`: exited `0` with 0 errors/warnings.
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed cleanly.
  - Live `playwright-cli` (`1440×900`, 0 console errors):
    - Created share link `/t/vt_qAhqhZjs` -> rendered `"Shared Song"` (`Starboy` — The Weeknd) and closed back cleanly to `/`.
    - Switched to Pure Black (`data-theme="black"`): verified `.vesper-spotlight-card` computed `backgroundColor === "rgb(0, 0, 0)"`, `borderBottomColor === "rgba(255, 255, 255, 0.08)"`, zero reddish bleed.
    - Collapsed sidebar into compact icon rail: pointer-dragged `Chill Vibes` below `Night Drive` (order updated cleanly to `[Night Drive, Chill Vibes]`), then pointer-dragged currently playing track from `PlayerBar` onto compact `Night Drive` (`0 tracks` -> `1 tracks`, `"Added to Night Drive."` toast, `fullscreenLyricsOpen: false`).
    - Inspected screenshots visually and deleted `.playwright-cli/`.
  - **Pending manual deploy**: Updated `/firestore.rules` (owner moderation + `ownerBadge` validation) should be published via Firebase Console or an owner-authorized Firebase CLI session.

## 54. Cover-Adaptive Seek Bar & Play/Pause Controls in Fullscreen Now Playing
- **Pure Cover-Palette Control Derivation (`/src/utils/accentColor.ts`)**:
  - Added `CoverControlsPalette`, `parseRgbTriplet`, `getRelativeLuminanceFromRgb`, `getContrastInkHexFromRgb` (`luminance > 0.18` -> `#070709`, else `#FCFCFC`), and `deriveCoverControlsPalette(palette)`.
  - Returns `null` when `palette` is absent or monochrome/grayscale so black-and-white artwork preserves the active Vesper theme fallback (`var(--vesper-accent)` + `#FCFCFC`), and otherwise derives a cover-harmonized `barGradient`, `playButtonBg`, `playButtonHoverBg`, and WCAG-safe `playButtonFg`.
- **Scoped CSS Overrides & Fullscreen Wiring (`/src/index.css`, `/src/components/FullscreenLyricsModal.tsx`)**:
  - Scoped `[data-fullscreen-lyrics="true"][data-cover-adaptive="true"]` CSS rules for `.vesper-fs-play-btn` rest/hover gradients and icon color, cover-matched `:focus-visible` rings, `.vesper-range` slider thumb glow, and active lyric/control `#F06078` overrides without leaking outside the fullscreen modal.
  - Updated `FullscreenLyricsModal.tsx` to set `data-fullscreen-lyrics="true"`, `data-cover-adaptive`, and scoped CSS variables (`--vesper-fs-accent-rgb`, `--vesper-fs-bar-bg`, `--vesper-fs-play-bg`, `--vesper-fs-play-hover-bg`, `--vesper-fs-play-fg`) from `deriveCoverControlsPalette(coverPalette)`, driving `[data-testid="fullscreen-progress-fill"]`, `[data-testid="fullscreen-play-btn"]`, and `InstrumentalDots`.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **241/241 passed** (new test #241 covering `deriveCoverControlsPalette` and `getContrastInkHexFromRgb`).
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed.
  - Live `playwright-cli` (`1440×900`, `pageErrors: []`):
    - *All The Stars* (Kendrick Lamar, SZA): verified `data-cover-adaptive="true"`, golden cover palette (`--vesper-fs-accent-rgb: 213, 181, 62`), seek progress fill (`linear-gradient(90deg, rgb(176, 147, 38), rgb(213, 181, 62))`), Play/Pause button (`linear-gradient(145deg, rgb(210, 174, 45), rgb(168, 140, 36))` rest / brightened gold hover), and `#070709` ink.
    - *Midnight City (Orchestral)*: confirmed dynamic re-adaptation to warm amber-orange (`--vesper-fs-accent-rgb: 241, 157, 34`) across both seek bar fill and Play/Pause button.
    - *As You Are* (The Weeknd, B&W cover): verified `data-cover-adaptive="false"` clean fallback to `#FCFCFC` Play/Pause button and theme progress fill.
    - Inspected screenshots visually and removed `.playwright-cli/`.

## 55. Enhanced Cover Color Extraction & Greyscale/Monochrome Backdrop + Control Adaptation
- **Upgraded Color Extraction & Monochrome Silver/Slate Palettes (`/src/utils/accentColor.ts`)**:
  - Upgraded `extractAmbientPaletteFromPixels` to 36 hue buckets (`10°` resolution) with `±1` neighbor-cluster scoring and averaging so boundary hues stay pure without splitting, plus `harmonizeCoverTone` proportional saturation lift so muted tones stay authentic while rich hues remain luminous.
  - Replaced the red/crimson fallback on monochrome covers (`isMonochrome: true`) with `buildMonochromeGrayPalette(meanLum, coolShift)` calibrated to the artwork's real brightness and cool/warm slate balance (neutral charcoal, slate-silver, and luminous platinum halo, zero crimson bleed).
  - Updated `sampleAmbientRgbFromImage` to return `palette.primaryRgb` for monochrome covers too, and updated `deriveCoverControlsPalette` so monochrome covers derive metallic platinum/silver progress bar and Play/Pause button gradients with WCAG-safe `#070709` icon ink.
- **Backdrop, Controls, MiniPlayer, RightPanel & App Shell Wiring**:
  - Updated `/src/components/FullscreenLyricsModal.tsx` to preserve monochrome `coverPalette` instead of dropping to `null` (avoiding generic crimson fallback flashes), desaturate the blurred `<ResilientCoverImg>` backdrop (`saturate-[0.12] contrast-[1.08]`) for B&W photography, and add an adaptive glow shadow on `[data-testid="fullscreen-progress-fill"]`.
  - Updated `/src/components/MiniPlayer.tsx`, `/src/components/RightPanel.tsx`, and `/src/App.tsx` so monochrome/greyscale and softly muted covers adapt cleanly to silver/slate tones across the app shell, RightPanel lyrics preview card (with improved gradient contrast opacity), and detached/floating MiniPlayer.
- **Verification**:
  - `npx --yes tsx --test src/utils/logic.test.ts`: **241/241 passed** (including updated assertions verifying neutral silver/slate RGB extraction and monochrome controls contrast).
  - `compile_applet`, `lint_applet` (`tsc --noEmit`), `TAURI_ENV_PLATFORM=windows npx vite build`, `TAURI_ENV_PLATFORM=android npx vite build`, and `npm run build:web` all passed cleanly.
  - Live `playwright-cli` (`1440×900`, `pageErrors: []`):
    - *As You Are* (*Beauty Behind The Madness* B&W cover): verified `data-cover-adaptive="true"`, neutral silver palette (`--vesper-fs-accent-rgb: 214, 214, 214`), silver-slate seek bar + platinum Play button (`#070709` ink), and charcoal-silver ambient backdrop with zero crimson/red bleed.
    - *Often The Weeknd* (multi-tone indigo/amber cover): verified smooth dual-tone backdrop + sapphire Play button (`#FCFCFC` ink).
    - *All The Stars* (Black Panther silver claw cover): verified monochrome platinum adaptation matching the cover art.
    - Inspected screenshots visually and removed `.playwright-cli/`.
