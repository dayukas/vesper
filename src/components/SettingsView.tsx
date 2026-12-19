import { useState } from 'react';
import {
  Folder,
  FolderPlus,
  Globe,
  HardDrive,
  RefreshCw,
  Shuffle,
  Sliders,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { AppSettings, DiskCacheLimitMb } from '../types/music';
import { AUDIO_OUTPUT_DEVICES } from '../services/musicService';

interface SettingsViewProps {
  settings: AppSettings;
  cacheUsedMb: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onScanFolder: (folderPath: string) => void;
  onClearCache: () => void;
}

const CACHE_LIMIT_OPTIONS: Array<{ value: DiskCacheLimitMb; label: string }> = [
  { value: 500, label: '500 MB' },
  { value: 1024, label: '1 GB' },
  { value: 2048, label: '2 GB' },
];

export function SettingsView({
  settings,
  cacheUsedMb,
  onUpdateSettings,
  onScanFolder,
  onClearCache,
}: SettingsViewProps) {
  const [newFolderPath, setNewFolderPath] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderPath.trim();
    if (!trimmed) {
      setFolderError('Enter a folder path to watch (e.g., ~/Music/HiRes).');
      return;
    }
    if (settings.localFolders.includes(trimmed)) {
      setFolderError('That folder is already in your watch list.');
      return;
    }
    setFolderError(null);
    onUpdateSettings({ localFolders: [...settings.localFolders, trimmed] });
    setNewFolderPath('');
  };

  const handleRemoveFolder = (folder: string) => {
    onUpdateSettings({
      localFolders: settings.localFolders.filter((f) => f !== folder),
    });
  };

  const cachePct = Math.min(100, Math.round((cacheUsedMb / settings.diskCacheLimitMb) * 100));

  return (
    <div className="mx-auto max-w-[920px] space-y-6 px-6 py-6 pb-14">
      {/* Header */}
      <div className="border-b border-[#202024] pb-4">
        <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
          Settings
        </h1>
        <p className="mt-1 text-[13.5px] text-[#707070]">
          Configure local library folders, cache limits, online streaming sources, audio output routing, and shuffle behavior.
        </p>
      </div>

      {/* 1. Local Music Folders */}
      <section
        aria-labelledby="settings-folders-heading"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <Folder className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-folders-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Local Music Folders
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#707070]">
                Directories watched for FLAC, WAV, ALAC, MP3, and M4A tracks.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {settings.localFolders.length === 0 ? (
            <p className="rounded-xl border border-[#1d1d24] bg-[#121216] px-4 py-3 text-[12.5px] text-[#707070]">
              No folders configured yet. Add a local path below to begin indexing.
            </p>
          ) : (
            settings.localFolders.map((folder) => (
              <div
                key={folder}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[12.5px] text-[#FCFCFC]">{folder}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onScanFolder(folder)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-3 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveFolder(folder)}
                    aria-label={`Remove folder ${folder}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleAddFolder} className="mt-4 flex flex-wrap items-center gap-2.5">
          <label htmlFor="settings-add-folder" className="sr-only">
            Add local music folder path
          </label>
          <input
            id="settings-add-folder"
            type="text"
            value={newFolderPath}
            onChange={(e) => {
              setNewFolderPath(e.target.value);
              if (folderError) setFolderError(null);
            }}
            placeholder="e.g., ~/Music/HiRes or D:\Lossless"
            className="h-9.5 min-w-[220px] flex-1 rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 font-mono text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-9.5 shrink-0 items-center gap-2 rounded-full bg-[#242428] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Folder</span>
          </button>
        </form>
        {folderError && (
          <p className="mt-2 text-[12px] text-[#F85038]" role="alert">
            {folderError}
          </p>
        )}
      </section>

      {/* 2. Disk Cache Limit */}
      <section
        aria-labelledby="settings-cache-heading"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <HardDrive className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-cache-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Disk Cache Limit
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#707070]">
                Storage cap for offline Audius stream buffers, artwork thumbnails, and lyric files.
              </p>
            </div>
          </div>

          <div
            className="flex items-center gap-1 rounded-full border border-[#242428] bg-[#141418] p-1"
            role="radiogroup"
            aria-label="Disk cache limit"
          >
            {CACHE_LIMIT_OPTIONS.map((opt) => {
              const active = settings.diskCacheLimitMb === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateSettings({ diskCacheLimitMb: opt.value })}
                  className={`rounded-full px-3.5 py-1.5 font-mono text-[12px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#D01840] text-[#FCFCFC]'
                      : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
          <div className="min-w-[180px] flex-1">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="text-[#B8B8C0]">Current cache usage</span>
              <span className="font-mono text-[#FCFCFC] tabular-nums">
                {cacheUsedMb} MB / {settings.diskCacheLimitMb === 500 ? '500 MB' : `${settings.diskCacheLimitMb / 1024} GB`}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242428]">
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${cachePct}%`,
                  background: 'linear-gradient(90deg, #D01840, #F06078)',
                }}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={cacheUsedMb === 0}
            onClick={onClearCache}
            className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1b1b22] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Cache</span>
          </button>
        </div>
      </section>

      {/* 3. Audio Output & WASAPI */}
      <section
        aria-labelledby="settings-audio-heading"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
            <Volume2 className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="flex-1">
            <h2
              id="settings-audio-heading"
              className="font-display text-[16px] font-semibold text-[#FCFCFC]"
            >
              Audio Output
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#707070]">
              Device routing and exclusive mode options for lossless desktop playback.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="settings-audio-device"
              className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]"
            >
              Output device
            </label>
            <select
              id="settings-audio-device"
              value={settings.audioOutputDevice}
              onChange={(e) => onUpdateSettings({ audioOutputDevice: e.target.value })}
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 text-[13px] text-[#FCFCFC] focus:border-[#F06078] focus:outline-none"
            >
              {AUDIO_OUTPUT_DEVICES.map((device) => (
                <option key={device} value={device} className="bg-[#16161b] text-[#FCFCFC]">
                  {device}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[#FCFCFC]">WASAPI Exclusive Mode</p>
              <p className="mt-0.5 text-[12px] text-[#707070]">
                Bypass the Windows mixer for bit-perfect FLAC/WAV output when connected to your desktop audio engine.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.wasapiExclusive}
              aria-label="Toggle WASAPI Exclusive Mode"
              onClick={() => onUpdateSettings({ wasapiExclusive: !settings.wasapiExclusive })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.wasapiExclusive ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.wasapiExclusive ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 4. Playback: Crossfade & Fewer Repeats */}
      <section
        aria-labelledby="settings-playback-heading"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
            <Sliders className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="settings-playback-heading"
              className="font-display text-[16px] font-semibold text-[#FCFCFC]"
            >
              Playback &amp; Smart Shuffle
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#707070]">
              Tune transitions between tracks and how aggressively Smart Shuffle spaces out artists.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {/* Crossfade slider */}
          <div className="rounded-xl border border-[#202024] bg-[#131318] px-4 py-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <label
                htmlFor="settings-crossfade-slider"
                className="text-[13.5px] font-medium text-[#FCFCFC]"
              >
                Crossfade duration
              </label>
              <span className="font-mono text-[12.5px] font-medium text-[#F06078] tabular-nums">
                {settings.crossfadeSec === 0 ? 'Off' : `${settings.crossfadeSec.toFixed(1)}s`}
              </span>
            </div>
            <div className="group/range relative flex h-5 items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242428]">
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${(settings.crossfadeSec / 12) * 100}%`,
                    background: 'linear-gradient(90deg, #D01840, #F06078)',
                  }}
                />
              </div>
              <input
                id="settings-crossfade-slider"
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={settings.crossfadeSec}
                onChange={(e) => onUpdateSettings({ crossfadeSec: Number(e.target.value) })}
                aria-label="Crossfade duration in seconds"
                className="vesper-range absolute inset-0 h-full w-full"
              />
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10.5px] text-[#707070] tabular-nums">
              <span>0s (Gapless)</span>
              <span>6s</span>
              <span>12s</span>
            </div>
          </div>

          {/* Fewer Repeats Smart Shuffle Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Fewer Repeats (Smart Shuffle)
                </p>
                <p className="mt-0.5 text-[12px] text-[#707070]">
                  Widens artist and album spacing across shuffled queues for fresher sessions.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.fewerRepeats}
              aria-label="Toggle Fewer Repeats smart shuffle"
              onClick={() => onUpdateSettings({ fewerRepeats: !settings.fewerRepeats })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.fewerRepeats ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.fewerRepeats ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 5. Online Streaming Sources (Optional Jamendo Client ID) */}
      <section
        aria-labelledby="settings-online-heading"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <Globe className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-online-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Online Streaming Sources
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#707070]">
                Audius, Radio Browser, and MusicBrainz / Cover Art Archive work with no API key. Add an optional free Jamendo client_id to unlock Creative Commons MP3 search.
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${
              settings.jamendoClientId.trim()
                ? 'border-[#F06078]/35 bg-[#201219] text-[#F06078]'
                : 'border-[#28282C] bg-[#141418] text-[#707070]'
            }`}
          >
            {settings.jamendoClientId.trim() ? 'Jamendo enabled' : 'Jamendo optional'}
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          <label
            htmlFor="settings-jamendo-client-id"
            className="block text-[12.5px] font-medium text-[#B8B8C0]"
          >
            Jamendo API v3 <span className="font-mono text-[11.5px] text-[#707070]">client_id</span> (optional)
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              id="settings-jamendo-client-id"
              type="text"
              value={settings.jamendoClientId}
              onChange={(e) => onUpdateSettings({ jamendoClientId: e.target.value })}
              placeholder="Paste your free Jamendo client_id (leave blank to skip)"
              spellCheck={false}
              autoComplete="off"
              className="h-9.5 min-w-[240px] flex-1 rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 font-mono text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
            {settings.jamendoClientId && (
              <button
                type="button"
                onClick={() => onUpdateSettings({ jamendoClientId: '' })}
                className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-4 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-[12px] text-[#707070]">
            Stored locally in your browser preferences. When blank, Explore falls back gracefully to Audius and your local library.
          </p>
        </div>
      </section>
    </div>
  );
}
