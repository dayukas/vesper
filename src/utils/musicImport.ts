import type { ArtworkVariant, Track } from '../types/music';
import { normalizeText } from './formatters';
import { validatePublicHttpsUrlSyntax } from './serverSecurity';

export const MAX_LOCAL_AUDIO_BYTES = 200 * 1024 * 1024; // 200 MB per file guard
export const MAX_DROP_FILES = 250;
export const MAX_FOLDER_SCAN_DEPTH = 6;

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'wav',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'webm',
  'aiff',
  'aif',
  'alac',
  'wma',
]);

export const SUPPORTED_AUDIO_ACCEPT =
  'audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.oga,.opus,.webm,.aiff,.aif,.alac,.wma';

const NON_AUDIO_MIME_PREFIXES = ['image/', 'text/', 'application/pdf', 'application/zip'];

const NOISE_TAG_RE =
  /\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|visualizer|lyric\s*video|hd|4k)|lyrics?|hq|hd|4k|320\s*kbps|flac|mp3|wav|m4a|explicit|clean|audio\s*only|mastered)\s*[\)\]]/gi;

const TRACK_NUMBER_PREFIX_RE = /^(?:\d{1,3}\s*[-._–—]\s*|\[\d{1,3}\]\s*|\(\d{1,3}\)\s*)/;

const ACCENT_PALETTES: ArtworkVariant['palette'][] = [
  ['#150b0e', '#351722', '#f06078'],
  ['#0b1518', '#143844', '#5eead4'],
  ['#14101c', '#2c1e4a', '#a78bfa'],
  ['#1a120a', '#402612', '#fbbf24'],
  ['#0e1510', '#1c3b28', '#6ee7b7'],
  ['#180d16', '#3b1834', '#f472b6'],
];

const MOTIFS: ArtworkVariant['motif'][] = ['waves', 'rings', 'prism', 'horizon', 'grid'];

export function getFileExtension(filename: string): string {
  const clean = filename.trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function isSupportedAudioFile(file: { name: string; type?: string; size?: number }): boolean {
  if (!file || typeof file.name !== 'string' || !file.name.trim()) return false;
  if (typeof file.size === 'number' && file.size === 0) return false;
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && NON_AUDIO_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix))) {
    return false;
  }
  const ext = getFileExtension(file.name);
  if (ext && SUPPORTED_AUDIO_EXTENSIONS.has(ext)) return true;
  // Allow audio/* MIME types even if extension is uncommon, excluding generic video containers unless audio ext
  if (mime.startsWith('audio/')) return true;
  return false;
}

export function isCsvFile(file: { name: string; type?: string }): boolean {
  if (!file || typeof file.name !== 'string') return false;
  const ext = getFileExtension(file.name);
  if (ext === 'csv') return true;
  const mime = (file.type || '').toLowerCase().trim();
  return mime === 'text/csv' || mime === 'application/vnd.ms-excel';
}

export interface ParsedAudioMeta {
  title: string;
  artist: string;
  album: string;
  formatExt: string;
  formatLabel: string;
}

function cleanSegment(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(NOISE_TAG_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Extracts clean artist, title, and album metadata from common local audio filenames.
 * Examples:
 * - "01 - Daft Punk - Instant Crush.flac" -> artist: "Daft Punk", title: "Instant Crush"
 * - "02. Midnight_City.mp3" -> title: "Midnight City", artist from parentFolder if provided
 * - "Frank Ocean - Blonde - Pink + White.m4a" -> artist: "Frank Ocean", album: "Blonde", title: "Pink + White"
 */
export function parseAudioFilename(filename: string, parentFolderName?: string): ParsedAudioMeta {
  const extRaw = getFileExtension(filename);
  const formatExt = (extRaw || 'AUDIO').toUpperCase();
  const formatLabel = `Local · ${formatExt}`;
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  const withoutTrackNum = withoutExt
    .replace(TRACK_NUMBER_PREFIX_RE, '')
    .trim();
  const stripped = withoutTrackNum
    .replace(/\s+[–—]\s+/g, ' - ')
    .replace(/_-_/g, ' - ')
    .replace(/_/g, ' ')
    .replace(NOISE_TAG_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(TRACK_NUMBER_PREFIX_RE, '')
    .trim();
  const safeFolder = parentFolderName ? cleanSegment(parentFolderName) : '';
  const meaningfulFolder =
    safeFolder &&
    !/^(?:music|downloads|audio|tracks|songs|desktop|documents|imports?)$/i.test(safeFolder)
      ? safeFolder
      : '';

  const parts = stripped
    .split(/\s+-\s+/)
    .map((p) => cleanSegment(p))
    .filter(Boolean);

  if (parts.length >= 3) {
    return {
      artist: parts[0] || meaningfulFolder || 'Local Artist',
      album: parts[1] || meaningfulFolder || 'Local Import',
      title: parts.slice(2).join(' - ') || stripped,
      formatExt,
      formatLabel,
    };
  }

  if (parts.length === 2) {
    return {
      artist: parts[0] || meaningfulFolder || 'Local Artist',
      title: parts[1] || stripped,
      album: meaningfulFolder || 'Local Import',
      formatExt,
      formatLabel,
    };
  }

  const finalTitle = cleanSegment(stripped) || cleanSegment(withoutExt) || 'Untitled Track';
  return {
    artist: meaningfulFolder || 'Local Artist',
    title: finalTitle,
    album: meaningfulFolder || 'Local Import',
    formatExt,
    formatLabel,
  };
}

/**
 * Generates a deterministic obsidian-harmonized artwork variant from title + artist.
 */
export function buildLocalTrackArtwork(title: string, artist: string): ArtworkVariant {
  const seedStr = `${title}|${artist}`.toLowerCase();
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  const abs = Math.abs(hash);
  const monogram = (title || artist || 'MU').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'MU';
  return {
    palette: ACCENT_PALETTES[abs % ACCENT_PALETTES.length],
    motif: MOTIFS[abs % MOTIFS.length],
    monogram,
  };
}

/**
 * Builds a stable deduplication key for local audio files.
 */
export function buildLocalTrackDedupeKey(meta: {
  title: string;
  artist: string;
  fileName?: string;
  sizeBytes?: number;
}): string {
  const t = normalizeText(meta.title);
  const a = normalizeText(meta.artist);
  if (t && a && a !== 'local artist') {
    return `at:${a}|${t}`;
  }
  const fname = (meta.fileName || '').trim().toLowerCase();
  const sz = typeof meta.sizeBytes === 'number' && meta.sizeBytes > 0 ? meta.sizeBytes : 0;
  if (fname) {
    return sz > 0 ? `fs:${fname}|${sz}` : `fn:${fname}`;
  }
  return `at:${a || 'local'}|${t}`;
}

export interface StagedLocalFile {
  key: string;
  file: File;
  meta: ParsedAudioMeta;
  parentFolder?: string;
  isDuplicate: boolean;
}

export interface ClassifiedImportBatch {
  accepted: StagedLocalFile[];
  csvFiles: File[];
  duplicateCount: number;
  unsupportedCount: number;
  oversizedCount: number;
  truncatedCount: number;
}

/**
 * Classifies and deduplicates incoming files dropped or picked by the user.
 */
export function classifyImportFiles(
  files: ReadonlyArray<File & { relativeFolder?: string }>,
  existingTracks: ReadonlyArray<Pick<Track, 'title' | 'artist' | 'filePath' | 'offlineSizeBytes'>> = [],
  options?: { maxFiles?: number; maxBytes?: number }
): ClassifiedImportBatch {
  const maxFiles = options?.maxFiles ?? MAX_DROP_FILES;
  const maxBytes = options?.maxBytes ?? MAX_LOCAL_AUDIO_BYTES;

  const seenKeys = new Set<string>();
  for (const t of existingTracks) {
    seenKeys.add(
      buildLocalTrackDedupeKey({
        title: t.title,
        artist: t.artist,
        fileName: t.filePath,
        sizeBytes: t.offlineSizeBytes,
      })
    );
    if (t.filePath) {
      seenKeys.add(buildLocalTrackDedupeKey({ title: '', artist: '', fileName: t.filePath, sizeBytes: t.offlineSizeBytes }));
    }
  }

  const accepted: StagedLocalFile[] = [];
  const csvFiles: File[] = [];
  let duplicateCount = 0;
  let unsupportedCount = 0;
  let oversizedCount = 0;
  let truncatedCount = 0;

  for (const file of files) {
    if (isCsvFile(file)) {
      csvFiles.push(file);
      continue;
    }
    if (!isSupportedAudioFile(file)) {
      unsupportedCount += 1;
      continue;
    }
    if (file.size > maxBytes) {
      oversizedCount += 1;
      continue;
    }
    if (accepted.length >= maxFiles) {
      truncatedCount += 1;
      continue;
    }

    const relPath =
      file.relativeFolder ||
      ((file as File & { webkitRelativePath?: string }).webkitRelativePath || '');
    const folderSegments = relPath.split('/').filter(Boolean);
    const parentFolder =
      folderSegments.length >= 2 ? folderSegments[folderSegments.length - 2] : folderSegments[0] || undefined;

    const meta = parseAudioFilename(file.name, parentFolder);
    const key = buildLocalTrackDedupeKey({
      title: meta.title,
      artist: meta.artist,
      fileName: file.name,
      sizeBytes: file.size,
    });
    const fileSizeKey = buildLocalTrackDedupeKey({
      title: '',
      artist: '',
      fileName: file.name,
      sizeBytes: file.size,
    });

    const isDuplicate = seenKeys.has(key) || seenKeys.has(fileSizeKey);
    if (isDuplicate) {
      duplicateCount += 1;
    } else {
      seenKeys.add(key);
      seenKeys.add(fileSizeKey);
    }

    accepted.push({
      key: `${key}-${accepted.length}-${file.size}`,
      file,
      meta,
      parentFolder,
      isDuplicate,
    });
  }

  return {
    accepted,
    csvFiles,
    duplicateCount,
    unsupportedCount,
    oversizedCount,
    truncatedCount,
  };
}

/**
 * Builds an initial Track object for a local audio file (before IndexedDB persistence measures exact duration).
 */
export function buildLocalTrackFromFile(
  staged: Pick<StagedLocalFile, 'file' | 'meta'>,
  index: number,
  options?: { blobUrl?: string; durationSec?: number; idPrefix?: string }
): Track {
  const now = new Date().toISOString().slice(0, 10);
  const idBase = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${index}`;
  return {
    id: `${options?.idPrefix || 'usr-loc'}-${idBase}`,
    title: staged.meta.title,
    artist: staged.meta.artist,
    album: staged.meta.album,
    durationSec: options?.durationSec && options.durationSec > 0 ? options.durationSec : 180,
    source: 'local',
    playable: true,
    blobUrl: options?.blobUrl,
    filePath: staged.file.name,
    formatLabel: staged.meta.formatLabel,
    genre: 'Local',
    energy: 0.55,
    plays: 0,
    addedAt: now,
    offlineSizeBytes: staged.file.size,
    artwork: buildLocalTrackArtwork(staged.meta.title, staged.meta.artist),
  };
}

export interface ValidatedAudioUrlResult {
  valid: boolean;
  error?: string;
  url?: string;
  title?: string;
  artist?: string;
  formatLabel?: string;
}

/**
 * Strictly validates a direct HTTPS audio stream URL and infers clean metadata.
 */
export function validateDirectAudioUrl(
  rawUrl: string,
  customTitle?: string,
  customArtist?: string
): ValidatedAudioUrlResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste an HTTPS audio link to continue.' };
  }
  let parsed: URL;
  try {
    parsed = validatePublicHttpsUrlSyntax(trimmed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Enter a valid public HTTPS audio URL.';
    return { valid: false, error: msg };
  }

  const pathname = parsed.pathname || '';
  const lastSeg = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
  const ext = getFileExtension(lastSeg);
  const formatLabel = ext && SUPPORTED_AUDIO_EXTENSIONS.has(ext) ? `Stream · ${ext.toUpperCase()}` : 'HTTPS Stream';
  const parsedFromFile = lastSeg ? parseAudioFilename(lastSeg) : null;
  const hostClean = parsed.hostname.replace(/^www\./i, '');

  const title =
    (customTitle || '').trim() ||
    (parsedFromFile && parsedFromFile.title && parsedFromFile.title !== 'Untitled Track'
      ? parsedFromFile.title
      : '') ||
    hostClean ||
    'Audio Stream';

  const artist =
    (customArtist || '').trim() ||
    (parsedFromFile && parsedFromFile.artist && parsedFromFile.artist !== 'Local Artist'
      ? parsedFromFile.artist
      : '') ||
    hostClean;

  return {
    valid: true,
    url: parsed.toString(),
    title,
    artist,
    formatLabel,
  };
}

/**
 * Builds a Track record from a validated direct HTTPS audio URL.
 */
export function buildTrackFromAudioUrl(validated: Required<Pick<ValidatedAudioUrlResult, 'url' | 'title' | 'artist' | 'formatLabel'>>): Track {
  const now = new Date().toISOString().slice(0, 10);
  return {
    id: `usr-url-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: validated.title,
    artist: validated.artist,
    album: 'Audio Stream',
    durationSec: 180,
    source: 'local',
    playable: true,
    streamUrl: validated.url,
    formatLabel: validated.formatLabel,
    genre: 'Stream',
    energy: 0.55,
    plays: 0,
    addedAt: now,
    artwork: buildLocalTrackArtwork(validated.title, validated.artist),
  };
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (f: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: FileSystemEntryLike[]) => void, error?: (err: unknown) => void) => void;
  };
}

/**
 * Recursively collects File objects from a DataTransfer drop event, supporting both plain files
 * and nested folders via `webkitGetAsEntry` with bounded depth and file count.
 */
export async function readDroppedDataTransferFiles(
  dataTransfer: DataTransfer,
  options?: { maxFiles?: number; maxDepth?: number }
): Promise<Array<File & { relativeFolder?: string }>> {
  const maxFiles = options?.maxFiles ?? MAX_DROP_FILES;
  const maxDepth = options?.maxDepth ?? MAX_FOLDER_SCAN_DEPTH;
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];

  const entries: FileSystemEntryLike[] = [];
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const maybeEntry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry?.();
    if (maybeEntry) {
      entries.push(maybeEntry);
    }
  }

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).slice(0, maxFiles);
  }

  const collected: Array<File & { relativeFolder?: string }> = [];

  const readEntry = async (entry: FileSystemEntryLike, depth: number, folderPath: string): Promise<void> => {
    if (collected.length >= maxFiles || depth > maxDepth) return;
    if (entry.isFile && entry.file) {
      await new Promise<void>((resolve) => {
        entry.file!(
          (file) => {
            if (collected.length < maxFiles) {
              const annotated = file as File & { relativeFolder?: string };
              if (folderPath) {
                try {
                  Object.defineProperty(annotated, 'relativeFolder', {
                    value: folderPath,
                    configurable: true,
                  });
                } catch {
                  // Ignore if non-configurable
                }
              }
              collected.push(annotated);
            }
            resolve();
          },
          () => resolve()
        );
      });
      return;
    }

    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      const nextFolder = folderPath ? `${folderPath}/${entry.name}` : entry.name;
      // readEntries may return batches of <=100 items, so loop until empty
      for (let guard = 0; guard < 20 && collected.length < maxFiles; guard++) {
        const batch = await new Promise<FileSystemEntryLike[]>((resolve) => {
          reader.readEntries(
            (res) => resolve(res || []),
            () => resolve([])
          );
        });
        if (!batch.length) break;
        for (const child of batch) {
          if (collected.length >= maxFiles) break;
          await readEntry(child, depth + 1, nextFolder);
        }
      }
    }
  };

  for (const entry of entries) {
    if (collected.length >= maxFiles) break;
    await readEntry(entry, 0, '');
  }

  return collected;
}
