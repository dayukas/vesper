import {
  compareVersions,
  computeDownloadProgressPct,
  formatUpdateErrorMessage,
  isTauriDesktopRuntime,
  isValidSemverVersion,
  type DesktopUpdateInfo,
} from '../utils/desktopUpdater';

type PendingUpdaterHandle = {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
  downloadAndInstall: (
    onEvent?: (event: {
      event: 'Started' | 'Progress' | 'Finished';
      data?: { contentLength?: number; chunkLength?: number };
    }) => void
  ) => Promise<void>;
  close: () => Promise<void>;
};

let pendingHandle: PendingUpdaterHandle | null = null;

async function releasePendingHandle(): Promise<void> {
  if (pendingHandle) {
    try {
      await pendingHandle.close();
    } catch {
      // Non-fatal cleanup error
    }
    pendingHandle = null;
  }
}

export async function getDesktopAppVersion(): Promise<string | null> {
  if (!isTauriDesktopRuntime()) return null;
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return null;
  }
}

export async function checkForDesktopUpdate(): Promise<{
  currentVersion: string | null;
  update: DesktopUpdateInfo | null;
  error: string | null;
}> {
  if (!isTauriDesktopRuntime()) {
    return { currentVersion: null, update: null, error: null };
  }

  const currentVersion = await getDesktopAppVersion();

  try {
    await releasePendingHandle();
    const { check } = await import('@tauri-apps/plugin-updater');
    const result = await check();
    if (!result) {
      return { currentVersion, update: null, error: null };
    }

    const baseVersion = result.currentVersion || currentVersion || '0.0.0';
    if (
      !isValidSemverVersion(result.version) ||
      (isValidSemverVersion(baseVersion) && compareVersions(result.version, baseVersion) <= 0)
    ) {
      try {
        await result.close();
      } catch {
        // Ignore cleanup failure
      }
      return { currentVersion: baseVersion, update: null, error: null };
    }

    pendingHandle = result as unknown as PendingUpdaterHandle;
    return {
      currentVersion: baseVersion,
      update: {
        version: result.version,
        currentVersion: baseVersion,
        date: result.date,
        body: result.body,
      },
      error: null,
    };
  } catch (err) {
    return {
      currentVersion,
      update: null,
      error: formatUpdateErrorMessage(err),
    };
  }
}

export async function installDesktopUpdate(callbacks: {
  onProgress?: (downloadedBytes: number, totalBytes: number | null, progressPct: number | null) => void;
  onInstalling?: () => void;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!isTauriDesktopRuntime()) {
    return { ok: false, error: 'Updates are only available in the desktop app.' };
  }

  try {
    let handle = pendingHandle;
    if (!handle) {
      const checked = await checkForDesktopUpdate();
      if (checked.error) return { ok: false, error: checked.error };
      handle = pendingHandle;
      if (!handle) return { ok: false, error: 'No update is available.' };
    }

    let totalBytes: number | null = null;
    let downloadedBytes = 0;

    await handle.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        totalBytes =
          typeof event.data?.contentLength === 'number' && event.data.contentLength > 0
            ? event.data.contentLength
            : null;
        downloadedBytes = 0;
        callbacks.onProgress?.(0, totalBytes, computeDownloadProgressPct(0, totalBytes));
      } else if (event.event === 'Progress') {
        downloadedBytes += event.data?.chunkLength ?? 0;
        callbacks.onProgress?.(
          downloadedBytes,
          totalBytes,
          computeDownloadProgressPct(downloadedBytes, totalBytes)
        );
      } else if (event.event === 'Finished') {
        callbacks.onInstalling?.();
      }
    });

    await releasePendingHandle();

    // Relaunch the updated Windows app cleanly
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: formatUpdateErrorMessage(err) };
  }
}
