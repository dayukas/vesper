import { Pause, Play, Radio } from 'lucide-react';
import type { Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { Artwork } from './Artwork';

interface RadioViewProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
}

export function RadioView({
  tracks,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
}: RadioViewProps) {
  const stations = tracks.filter((t) => t.source === 'radio');
  const activeStation = stations.find((s) => s.id === currentTrackId) ?? null;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-6 pb-12">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Live Radio
          </h1>
          <p className="mt-1 text-[13.5px] text-[#B8B8C0]">
            Independent 24/7 radio streams authorized for direct playback inside Vesper
          </p>
        </div>
        {activeStation && (
          <div className="flex items-center gap-2.5 text-[13px] text-[#B8B8C0]">
            <Radio className="h-4 w-4 text-[#F85038]" aria-hidden="true" />
            <span>Tuned to</span>
            <span className="font-semibold text-[#FCFCFC]">{activeStation.title}</span>
          </div>
        )}
      </div>

      {/* Stations Grid */}
      <div className="grid grid-cols-2 gap-4">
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
                sizeClass="w-[104px] h-[104px]"
                roundedClass="rounded-xl"
              />

              <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                <div>
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="font-semibold text-[#F85038]">On Air</span>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="font-mono text-[#707070] tabular-nums">
                      {station.streamFrequency ?? 'Internet Radio'}
                    </span>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="font-mono text-[#707070] tabular-nums">
                      {formatCount(station.listeners ?? 0)}
                    </span>
                  </div>

                  <h2 className="mt-1.5 truncate font-display text-[19px] font-bold text-[#FCFCFC]">
                    {station.title}
                  </h2>
                  <p className="mt-0.5 text-[13px] font-medium text-[#B8B8C0]">{station.artist}</p>
                  <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-[#707070]">
                    {station.subtitle}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-[12px] text-[#707070]">{station.formatLabel}</span>
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(station, stations)
                    }
                    className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors whitespace-nowrap ${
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
