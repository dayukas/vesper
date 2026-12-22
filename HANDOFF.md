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

## Manual Steps Required

1. **Firebase Authorized Domains & Redeploy Web Bridge**:
   - Redeploy `dist/` to `https://vesper.ds-yukas.workers.dev` so the new `?desktopAuth=1` bridge route is live for Windows desktop users.
   - Confirm `vesper.ds-yukas.workers.dev` is in Firebase Console → Project `impressive-client-pg33w` (Firestore DB `ai-studio-vesper-2d3c1a6e-f843-4b74-8ac4-94f3a8400a4b`) → **Authentication** → **Settings** → **Authorized domains**.
   - With the system-browser handoff, `tauri.localhost` is **no longer required** for desktop Google Sign-In (it can still be left harmlessly if already added).

2. **Deploy `server.ts` if you want server-proxied features on desktop & web (Optional)**:
   - Right now `vesper.ds-yukas.workers.dev` only serves static SPA assets (HTML for `/api/*`).
   - Without a live `server.ts` backend, desktop & web still work with direct keyless CORS APIs (**Audius**, **iTunes**, **TheAudioDB**, **Internet Archive**, **MusicBrainz**, **LRCLIB**).
   - To enable **YouTube Data API**, **Jamendo**, **Deezer proxy**, **Spotify link import**, **Listening Party WebSockets**, and **share links** on desktop/Cloudflare, deploy `server.ts` to a Node host (e.g., Railway/Render/Fly) with CORS allowing `http://tauri.localhost`, `https://tauri.localhost`, and `https://vesper.ds-yukas.workers.dev`, and set `VITE_API_BASE_URL` at build time (or in GitHub Actions build env).

3. **Signed Auto-Updates (Optional)**:
   - See `README.md` for generating a keypair and adding `TAURI_SIGNING_PRIVATE_KEY` (GitHub Secret) + `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

## Verification Commands

- Unit tests: `bunx tsx --test src/utils/logic.test.ts`
- Type check: `bun run lint` (`tsc --noEmit`)
- Web build (Cloudflare): `bun run build:web` (outputs `dist/sw.js` and `dist/manifest.webmanifest`)
- Desktop web bundle (Tauri): `TAURI_ENV_PLATFORM=windows bun run build:web` (no `dist/sw.js`)
- Lockfile check: `bun install --frozen-lockfile --dry-run`
- Note: `cargo`/`rustc` is not installed in this container, so Rust compilation of `src-tauri/src/desktop_auth.rs` and the transparent miniplayer changes in `src-tauri/src/lib.rs` runs in the Windows GitHub Actions workflow (`.github/workflows/release-windows.yml`).


