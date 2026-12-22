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

## Manual Steps Required

1. **Fix Google Sign-In on Windows Desktop (Required)**:
   - Open **Firebase Console** → Project `ai-studio-vesper-2d3c1a6e-f843-4b74-8ac4-94f3a8400a4b` → **Authentication** → **Settings** → **Authorized domains**.
   - Click **Add domain** and add: `tauri.localhost`.
   - Note: `vesper.ds-yukas.workers.dev` should remain in the list for the web app.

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
