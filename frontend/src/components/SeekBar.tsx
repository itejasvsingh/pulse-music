"use client";

import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";

interface SeekBarProps {
  initialTime: number;
  effectiveDuration: number;
  subscribePlaybackTime?: (listener: (time: number) => void) => () => void;
  onSeek: (time: number) => void;
}

/** How far the song is: drag or tap to move. Only this component re-renders as the song plays. */
export function SeekBar({
  initialTime,
  effectiveDuration,
  subscribePlaybackTime,
  onSeek,
}: SeekBarProps) {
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
      <div className="relative h-8 rounded-lg short:h-6 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25">
          <div className="h-full bg-white" style={{ width: `${percent}%` }} />
        </div>
        {/* Stays inside the line's ends, where the native slider's own handle is */}
        <span
          aria-hidden="true"
          className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-transform ${scrubTime === null ? "" : "scale-150"}`}
          style={{ left: `calc(${percent}% + ${6 - percent * 0.12}px)` }}
        />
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
      <div className="-mt-0.5 flex justify-between text-[0.84rem] tabular-nums text-white/75">
        <span className={scrubTime === null ? "" : "font-semibold text-white"}>{formatDuration(shown)}</span>
        <span>-{formatDuration(Math.max(0, effectiveDuration - shown))}</span>
      </div>
    </div>
  );
}
