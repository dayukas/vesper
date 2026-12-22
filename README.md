# Vesper

Obsidian-dark music player for web (`vesper.ds-yukas.workers.dev`) and Windows desktop (Tauri v2 + Rust).

## Windows Desktop Installer (GitHub Actions)

The workflow `.github/workflows/release-windows.yml` builds lightweight Windows x64 `.exe` (NSIS) and `.msi` (WiX) installers on `windows-latest` so you don't need Rust installed locally.

- **Manual build:** Go to **Actions → Build Windows Installer (Tauri v2) → Run workflow** to download installers from the run's **Artifacts** (optionally check **Also publish installers to a GitHub Release**).
- **Tagged release:** Push a semantic version tag (`v0.1.0`, `v0.2.0`, etc.) to build and publish directly to **GitHub Releases**.

## Signed Auto-Updates Setup (One-Time)

The desktop app checks `https://github.com/dayukas/vesper/releases/latest/download/latest.json` strictly inside the Tauri runtime (never on the Cloudflare web build).

To enable signed auto-updates, you only need **one** GitHub Secret (`TAURI_SIGNING_PRIVATE_KEY`):

1. Generate a signing keypair locally (never commit the private key):
   ```bash
   bun run tauri signer generate --ci -w ~/.tauri/vesper.key
   ```
2. Add the **private key** contents (`~/.tauri/vesper.key`) as a GitHub Repository Secret:
   - Go to **GitHub Repo → Settings → Secrets and variables → Actions → New repository secret**
   - Name: `TAURI_SIGNING_PRIVATE_KEY`
   - Value: paste the contents of `~/.tauri/vesper.key`
   - *(No password secret is needed when generated with `--ci`; if you ever create a password-protected key, you can optionally also add `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.)*
3. Paste the **public key** (`~/.tauri/vesper.key.pub` — safe to commit) into `src-tauri/tauri.conf.json`:
   ```json
   "plugins": {
     "updater": {
       "pubkey": "<paste your vesper.key.pub content here>",
       "endpoints": [
         "https://github.com/dayukas/vesper/releases/latest/download/latest.json"
       ],
       "windows": {
         "installMode": "passive"
       }
     }
   }
   ```
4. Commit and push a version tag (e.g. `git tag v0.2.0 && git push origin v0.2.0`). GitHub Actions will automatically:
   - Sign both `.exe` and `.msi` installers (`.sig` files)
   - Generate `latest.json` with signatures and release URLs
   - Publish all assets to GitHub Releases so installed Vesper desktop apps detect and offer the update automatically.

> Keep `~/.tauri/vesper.key` backed up somewhere safe outside the repository — losing it prevents existing installs from verifying future updates.
