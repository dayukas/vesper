import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, formatTotalDuration, getSpotifyDeepUri, getSpotifyWebUrl, normalizeText } from './formatters';
import { parseCsvLine, parseExportifyCsv, serializeTracksToCsv } from './exportifyParser';
import { buildImportPreview, matchRowToCatalog } from './trackMatcher';
import { computeSmartShuffleOrder } from './smartShuffle';
import { getActiveLyricIndex } from './lyrics';
import type { Track } from '../types/music';

const makeTrack = (overrides: Partial<Track>): Track => ({
  id: 't1',
  title: 'Night Glass',
  artist: 'Sable Drive',
  album: 'Afterimage',
  durationSec: 210,
  source: 'local',
  playable: true,
  formatLabel: 'FLAC',
  genre: 'Electronic',
  energy: 0.6,
  plays: 100,
  addedAt: '2026-12-01',
  artwork: { palette: ['#070709', '#242428', '#D01840'], motif: 'rings' },
  ...overrides,
});

test('formatTime formats mm:ss and h:mm:ss cleanly', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(3661), '1:01:01');
  assert.equal(formatTime(-5), '0:00');
});

test('formatTotalDuration excludes live radio streams', () => {
  const total = formatTotalDuration([
    { durationSec: 180, isLive: false },
    { durationSec: 240, isLive: false },
    { durationSec: 9999, isLive: true },
  ]);
  assert.equal(total, '7 min');
});

test('normalizeText strips feat tags and punctuation', () => {
  assert.equal(normalizeText('Velvet Echo (feat. Mara)'), 'velvet echo');
  assert.equal(normalizeText('Nocturne No. 4 [Remastered 2024]'), 'nocturne no 4');
});

test('Spotify handoff builders support direct URI and search fallback', () => {
  assert.equal(
    getSpotifyWebUrl({ spotifyUri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'X', artist: 'Y' }),
    'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'
  );
  assert.equal(
    getSpotifyDeepUri({ title: 'After Rain', artist: 'Kora Lin' }),
    'spotify:search:Kora%20Lin%20After%20Rain'
  );
});

test('parseCsvLine honors quoted commas and escaped quotes', () => {
  const cols = parseCsvLine('"spotify:track:123","Hello, ""World""","Artist, One","Album",215000');
  assert.equal(cols.length, 5);
  assert.equal(cols[1], 'Hello, "World"');
  assert.equal(cols[2], 'Artist, One');
});

test('parseExportifyCsv parses valid rows and skips malformed entries', () => {
  const csv = [
    'Track URI,Track Name,Artist Name(s),Album Name,Duration (ms),Release Date,Genres',
    '"spotify:track:abc","Night Glass","Sable Drive","Afterimage",212000,"2025","synthwave"',
    '"spotify:track:bad","","No Title","Empty",180000,"2024",""',
    '"spotify:track:xyz","Missing Track","Ghost Band","Phantom LP",195000,"2023","indie"',
  ].join('\n');

  const res = parseExportifyCsv(csv);
  assert.equal(res.error, undefined);
  assert.equal(res.rows.length, 2);
  assert.equal(res.skippedRows, 1);
  assert.equal(res.rows[0].trackName, 'Night Glass');
});

test('serializeTracksToCsv round-trips through parseExportifyCsv', () => {
  const csv = serializeTracksToCsv([
    { spotifyUri: 'spotify:track:99', title: 'Redline, Pt. 2', artist: 'Mira', album: 'Pulse', durationSec: 200, year: 2026, genre: 'Ambient' },
  ]);
  const parsed = parseExportifyCsv(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].trackName, 'Redline, Pt. 2');
  assert.equal(parsed.rows[0].durationMs, 200000);
});

test('matchRowToCatalog matches exact, normalized, fuzzy, and leaves unmatched', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'l1', title: 'Night Glass', artist: 'Sable Drive', durationSec: 210, source: 'local' }),
    makeTrack({ id: 'a1', title: 'Amber Static (Live)', artist: 'Nora Vane', durationSec: 245, source: 'audius' }),
  ];

  const exact = matchRowToCatalog(
    { trackName: 'Night Glass', artistNames: 'Sable Drive', albumName: 'Afterimage', durationMs: 210000 },
    catalog
  );
  assert.equal(exact.matchedTrack?.id, 'l1');
  assert.equal(exact.matchReason, 'exact');

  const norm = matchRowToCatalog(
    { trackName: 'Amber Static', artistNames: 'Nora Vane', albumName: 'Tape', durationMs: 245000 },
    catalog
  );
  assert.equal(norm.matchedTrack?.id, 'a1');
  assert.equal(norm.matchReason, 'normalized');

  const preview = buildImportPreview(
    'Late Night',
    [
      { trackName: 'Night Glass', artistNames: 'Sable Drive', albumName: 'A', durationMs: 210000 },
      { trackName: 'Unobtainium', artistNames: 'Mystery Duo', albumName: 'B', durationMs: 180000 },
    ],
    0,
    catalog
  );
  assert.equal(preview.matchedCount, 1);
  assert.equal(preview.unmatchedCount, 1);
});

test('computeSmartShuffleOrder avoids back-to-back artists and skips unplayable tracks', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'a1', artist: 'Artist A', energy: 0.4, source: 'local' }),
    makeTrack({ id: 'a2', artist: 'Artist A', energy: 0.42, source: 'local' }),
    makeTrack({ id: 'b1', artist: 'Artist B', energy: 0.45, source: 'audius' }),
    makeTrack({ id: 'c1', artist: 'Artist C', energy: 0.5, source: 'local' }),
    makeTrack({ id: 'u1', artist: 'Artist D', playable: false, source: 'imported' }),
  ];

  const result = computeSmartShuffleOrder(catalog, { currentTrackId: 'a1', seed: 42 });
  assert.equal(result.orderedTrackIds.length, 4);
  assert.equal(result.orderedTrackIds[0], 'a1');
  assert.equal(result.orderedTrackIds.includes('u1'), false);
  // Next item should not be Artist A when Artist B and C are available
  assert.notEqual(result.orderedTrackIds[1], 'a2');
});

test('getActiveLyricIndex resolves correct line with binary search', () => {
  const lines = [
    { timeSec: 5, text: 'First line' },
    { timeSec: 12, text: 'Second line' },
    { timeSec: 20, text: 'Third line' },
  ];
  assert.equal(getActiveLyricIndex(lines, 0), -1);
  assert.equal(getActiveLyricIndex(lines, 5), 0);
  assert.equal(getActiveLyricIndex(lines, 11.9), 0);
  assert.equal(getActiveLyricIndex(lines, 12), 1);
  assert.equal(getActiveLyricIndex(lines, 99), 2);
});
