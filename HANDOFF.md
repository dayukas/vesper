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



