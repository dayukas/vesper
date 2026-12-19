import { useState } from 'react';
import { Loader2, Pause, Play, Radio, Search } from 'lucide-react';
import type { Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

interface RadioViewProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
}

const POPULAR_TAGS = ['electronic', 'ambient', 'jazz', 'lofi', 'synthwave', 'house'];

export function RadioView({
  tracks,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onAddOnlineTracks,
}: RadioViewProps) {
  const sampleStations = tracks.filter((t) => t.source === 'radio');
  const [liveStations, setLiveStations] = useState<Track[]>([]);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const runSearch = async (nextTag?: string) => {
    const activeTag = nextTag !== undefined ? nextTag : tag;
    setLoading(true);
    setStatusNote(null);
    const res = await onlineStreamingService.searchRadioStations({
      query,
      tag: activeTag,
      country,
      limit: 16,
    });
    setLoading(false);
    if (!res.online) {
      setStatusNote('Offline or Radio Browser unreachable — showing saved stations.');
      setLiveStations([]);
      return;
    }
    if (res.stations.length === 0) {
      setStatusNote('No stations matched that filter.');
      setLiveStations([]);
      return;
    }
    setLiveStations(res.stations);
    onAddOnlineTracks?.(res.stations);
  };

  const stations = liveStations.length > 0 ? liveStations : sampleStations;
  const activeStation = stations.find((s) => s.id === currentTrackId) ?? sampleStations.find((s) => s.id === currentTrackId) ?? null;

  return (
    <div className="mx-auto max-w-[1220px] space-y-6 px-6 py-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Live Radio
          </h1>
          <p className="mt-1 text-[13.5px] text-[#B8B8C0]">
            Search live internet radio stations worldwide via Radio Browser API
          </p>
        </div>
        {activeStation && (
          <div className="flex items-center gap-2 text-[13px] text-[#B8B8C0]">
            <Radio className="h-4 w-4 text-[#F85038]" aria-hidden="true" />
            <span>Tuned to</span>
            <span className="max-w-[240px] truncate font-semibold text-[#FCFCFC]">
              {activeStation.title}
            </span>
          </div>
        )}
      </div>

      {/* Radio Browser Search Bar */}
      <div className="space-y-3 rounded-2xl border border-[#202024] bg-[#0e0e13] p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="flex flex-wrap items-center gap-2.5"
        >
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Station name (e.g., SomaFM, NTS, Groove)..."
              aria-label="Search radio stations by name"
              className="h-9.5 w-full rounded-xl border border-[#28282C] bg-[#16161b] pr-3 pl-9.5 text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Country (e.g., Germany)"
            aria-label="Filter radio stations by country"
            className="h-9.5 w-44 rounded-xl border border-[#28282C] bg-[#16161b] px-3 text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
          />

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Radio className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>Search Stations</span>
          </button>

          {liveStations.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setLiveStations([]);
                setTag('');
                setQuery('');
                setCountry('');
                setStatusNote(null);
              }}
              className="h-9.5 rounded-full border border-[#28282C] bg-[#16161b] px-3.5 text-[12px] font-medium text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              Reset
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by radio tag">
          {POPULAR_TAGS.map((t) => {
            const active = tag === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  const next = active ? '' : t;
                  setTag(next);
                  runSearch(next);
                }}
                aria-pressed={active}
                className={`rounded-full px-3 py-1 text-[12px] font-medium capitalize transition-colors ${
                  active
                    ? 'bg-[#242428] text-[#F06078]'
                    : 'text-[#707070] hover:bg-[#17171d] hover:text-[#FCFCFC]'
                }`}
              >
                {t}
              </button>
            );
          })}
          {statusNote && (
            <span className="ml-auto text-[12px] text-[#707070]">{statusNote}</span>
          )}
        </div>
      </div>

      {/* Stations Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {stations.map((station) => {
          const isCurrent = currentTrackId === station.id;
          const active = isCurrent && isPlaying;
          return (
            <div
              key={station.id}
              className={`group flex items-stretch gap-4 rounded-2xl border p-3.5 transition-colors duration-150 ${
                isCurrent
                  ? 'border-[#4a1e2a] bg-[#171014]'
                  : 'border-[#202024] bg-[#0e0e13] hover:border-[#2e2e36] hover:bg-[#15151c]'
              }`}
            >
              <Artwork
                artwork={station.artwork}
                alt={station.title}
                sizeClass="w-[96px] h-[96px]"
                roundedClass="rounded-xl"
              />

              <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                <div>
                  <div className="flex items-center gap-2 text-[12px]">
                    <SourceTag source={station.source} playable={station.playable} />
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="font-mono text-[#707070] tabular-nums">
                      {station.country ?? station.streamFrequency ?? 'Internet Radio'}
                    </span>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="font-mono text-[#707070] tabular-nums">
                      {formatCount(station.listeners ?? 0)}
                    </span>
                  </div>

                  <h2 className="mt-1.5 truncate font-display text-[17.5px] font-bold text-[#FCFCFC]">
                    {station.title}
                  </h2>
                  <p className="mt-0.5 truncate text-[12.5px] font-medium text-[#B8B8C0]">{station.artist}</p>
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#707070]">
                    {station.subtitle}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="truncate text-[11.5px] text-[#707070]">{station.formatLabel}</span>
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(station, stations)
                    }
                    className={`inline-flex h-8.5 items-center gap-2 rounded-full px-4 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D01840] text-[#FCFCFC]'
                        : 'bg-[#242428] text-[#FCFCFC] hover:bg-[#D01840]'
                    }`}
                  >
                    {active ? (
                      <>
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>Listening</span>
                      </>
                    ) : (
                      <>
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>Tune In</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
