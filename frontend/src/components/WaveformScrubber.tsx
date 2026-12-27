"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";
import { waveformBars } from "@/lib/waveform";

interface WaveformScrubberProps {
  trackId: string;
  initialTime: number;
  effectiveDuration: number;
  subscribePlaybackTime?: (listener: (time: number) => void) => () => void;
  onSeek: (time: number) => void;
}

const Bars = memo(function Bars({ trackId, className }: { trackId: string; className: string }) {
  const bars = useMemo(() => waveformBars(trackId), [trackId]);
  return (
    <div className="flex h-full items-center gap-[3px]">
      {bars.map((height, i) => (
        <span key={i} className={`flex-1 rounded-full ${className}`} style={{ height: `${height * 100}%` }} />
      ))}
    </div>
  );
});

/** Seek bar drawn as a waveform. Only this component re-renders as the song plays. */
export function WaveformScrubber({
  trackId,
  initialTime,
  effectiveDuration,
  subscribePlaybackTime,
  onSeek,
}: WaveformScrubberProps) {
  const [time, setTime] = useState(initialTime);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const scrubbingRef = useRef(false);
  const latestScrubRef = useRef(0);

  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((nextTime) => {
      if (!scrubbingRef.current) setTime(nextTime);
    });
  }, [subscribePlaybackTime]);

  const max = effectiveDuration > 0 ? effectiveDuration : 100;
  const shown = Math.min(max, Math.max(0, scrubTime ?? time));
  const percent = (shown / max) * 100;

  const startScrub = () => {
    scrubbingRef.current = true;
    latestScrubRef.current = time;
    setScrubTime(time);
  };

  const commitScrub = () => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubTime(null);
    setTime(latestScrubRef.current);
    if (effectiveDuration > 0) onSeek(latestScrubRef.current);
  };

  return (
    <div
      className="select-none"
      // Not in the capture phase: that would keep the slider from hearing them too
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="relative h-12 rounded-lg short:h-9 has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-white">
        <Bars trackId={trackId} className="bg-white/25" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}>
          <Bars trackId={trackId} className="bg-[#b9a8ff]" />
        </div>
        {/* An invisible native slider does the work: reliable dragging, keyboard and screen readers */}
        <input
          type="range"
          aria-label="Seek audio position"
          aria-valuetext={`${formatDuration(shown)} of ${formatDuration(effectiveDuration)}`}
          min={0}
          max={max}
          step={0.5}
          value={shown}
          onPointerDown={startScrub}
          onTouchStart={startScrub}
          onChange={(e) => {
            const value = Number(e.target.value);
            latestScrubRef.current = value;
            if (scrubbingRef.current) {
              setScrubTime(value);
            } else {
              setTime(value);
              if (effectiveDuration > 0) onSeek(value);
            }
          }}
          onPointerUp={commitScrub}
          onPointerCancel={commitScrub}
          onTouchEnd={commitScrub}
          onTouchCancel={commitScrub}
          onBlur={commitScrub}
          className="absolute inset-0 h-full w-full cursor-pointer touch-none opacity-0"
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[13px] tabular-nums text-white/75">
        <span className={scrubTime === null ? "" : "font-semibold text-white"}>{formatDuration(shown)}</span>
        <span>-{formatDuration(Math.max(0, effectiveDuration - shown))}</span>
      </div>
    </div>
  );
}
