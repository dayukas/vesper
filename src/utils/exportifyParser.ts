import type { ExportifyRow } from '../types/music';

/**
 * Parse a single CSV line honoring RFC 4180 quoted values and escaped quotes ("").
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Normalize CSV header names so both Exportify v1 and v2 column names map cleanly.
 */
function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());
  for (const candidate of candidates) {
    const idx = normalized.indexOf(candidate.toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface ParseExportifyResult {
  rows: ExportifyRow[];
  skippedRows: number;
  error?: string;
}

/**
 * Parse an Exportify CSV export string into structured ExportifyRow entries.
 */
export function parseExportifyCsv(csvText: string): ParseExportifyResult {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { rows: [], skippedRows: 0, error: 'CSV input is empty.' };
  }

  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { rows: [], skippedRows: 0, error: 'Include a header row and at least one track row.' };
  }

  const headers = parseCsvLine(lines[0]);
  const uriIdx = findHeaderIndex(headers, ['Track URI', 'Spotify URI', 'URI']);
  const isrcIdx = findHeaderIndex(headers, ['ISRC', 'Track ISRC', 'Recording ISRC']);
  const nameIdx = findHeaderIndex(headers, ['Track Name', 'Title', 'Track', 'Song']);
  const artistIdx = findHeaderIndex(headers, ['Artist Name(s)', 'Artist Name', 'Artist', 'Artists']);
  const albumIdx = findHeaderIndex(headers, ['Album Name', 'Album']);
  const durIdx = findHeaderIndex(headers, ['Duration (ms)', 'Track Duration (ms)', 'Duration']);
  const dateIdx = findHeaderIndex(headers, ['Release Date', 'Album Release Date', 'Year']);
  const genresIdx = findHeaderIndex(headers, ['Genres', 'Artist Genres']);

  if (nameIdx === -1 || artistIdx === -1) {
    return {
      rows: [],
      skippedRows: lines.length - 1,
      error: 'Missing required columns: "Track Name" and "Artist Name(s)".',
    };
  }

  const rows: ExportifyRow[] = [];
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const trackName = (cols[nameIdx] ?? '').trim();
    const artistNames = (cols[artistIdx] ?? '').trim().replace(/;/g, ', ');
    if (!trackName || !artistNames) {
      skippedRows++;
      continue;
    }

    const rawDur = durIdx !== -1 ? Number((cols[durIdx] ?? '').trim()) : 0;
    const durationMs = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 210000;
    const rawIsrc = isrcIdx !== -1 ? (cols[isrcIdx] ?? '').trim() : '';
    const isrc = rawIsrc ? rawIsrc.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : undefined;

    rows.push({
      trackUri: uriIdx !== -1 ? (cols[uriIdx] ?? '').trim() || undefined : undefined,
      isrc: isrc || undefined,
      trackName,
      artistNames,
      albumName: albumIdx !== -1 ? (cols[albumIdx] ?? '').trim() || 'Single' : 'Single',
      durationMs,
      releaseDate: dateIdx !== -1 ? (cols[dateIdx] ?? '').trim() || undefined : undefined,
      genres: genresIdx !== -1 ? (cols[genresIdx] ?? '').trim() || undefined : undefined,
    });
  }

  return { rows, skippedRows };
}

/**
 * Serialize a list of tracks back into Exportify-compatible CSV text.
 */
export function serializeTracksToCsv(
  tracks: Array<{
    spotifyUri?: string;
    isrc?: string;
    title: string;
    artist: string;
    album: string;
    durationSec: number;
    year?: number;
    genre?: string;
  }>
): string {
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const header = 'Track URI,ISRC,Track Name,Artist Name(s),Album Name,Duration (ms),Release Date,Genres';
  const rows = tracks.map((t) =>
    [
      escape(t.spotifyUri ?? ''),
      escape(t.isrc ?? ''),
      escape(t.title),
      escape(t.artist),
      escape(t.album),
      String(Math.round((t.durationSec || 0) * 1000)),
      escape(t.year ? String(t.year) : ''),
      escape(t.genre ?? ''),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
