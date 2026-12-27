"use client";

import { useEffect, type RefObject } from "react";
import { letSleep, stayAwake } from "@/lib/keep-awake";
import { isAppleMobile } from "@/lib/platform";

/** After this the lock screen's buttons stop working until Pulse is opened, to save the battery. */
const PAUSED_FOR_MS = 60 * 60 * 1000;

/** Keeps the lock screen's buttons working on iPhones while a song is paused. */
export function useStayAwake(audioRef: RefObject<HTMLAudioElement | null>) {
  useEffect(() => {
    if (!isAppleMobile()) return;
    let pausedAt = 0;
    const isSong = (audio: EventTarget | null) =>
      audio !== null && audio === audioRef.current && !audioRef.current.currentSrc.startsWith("data:");
    const onPlaying = (event: Event) => {
      if (!isSong(event.target)) return;
      pausedAt = 0;
      letSleep();
    };
    const onPause = (event: Event) => {
      if (!isSong(event.target)) return;
      pausedAt = Date.now();
      stayAwake();
    };
    // Checked now and then, as long timers are not reliable on a locked phone
    const timer = setInterval(() => {
      if (!pausedAt || Date.now() - pausedAt < PAUSED_FOR_MS) return;
      pausedAt = 0;
      letSleep();
    }, 15_000);
    document.addEventListener("playing", onPlaying, true);
    document.addEventListener("pause", onPause, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener("playing", onPlaying, true);
      document.removeEventListener("pause", onPause, true);
    };
  }, [audioRef]);
}
