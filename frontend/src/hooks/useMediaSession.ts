"use client";

import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { getMediaSessionArtworkUrl } from "@/lib/offline";
import type { Track } from "@/lib/types";

interface AudioInterruptionResumeOptions {
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  wasInterruptedRef: MutableRefObject<boolean>;
  userPausedRef: MutableRefObject<boolean>;
  setIsPlaying: (playing: boolean) => void;
}

/** Paused again this soon after resuming by itself: something else wants the sound. */
const TAKEN_AGAIN_MS = 4000;

/**
 * Resumes playback after iOS audio interruptions (calls, Siri, app switches)
 * using staggered retries so CoreAudio has time to release the telephony route.
 */
export function useAudioInterruptionResume({
  audioRef,
  wasInterruptedRef,
  userPausedRef,
  setIsPlaying,
}: AudioInterruptionResumeOptions) {
  const resumedAtRef = useRef(-TAKEN_AGAIN_MS);

  // iPhones let one page play at a time. Two open Pulses, say in Safari and on the home screen, would
  // each see the other as an interruption and keep taking the sound back.
  useEffect(() => {
    const channel = "BroadcastChannel" in window ? new BroadcastChannel("pulse-playing") : null;
    const giveUp = () => {
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      audioRef.current?.pause();
      setIsPlaying(false);
    };
    const isSong = (target: EventTarget | null) =>
      target === audioRef.current && !audioRef.current?.currentSrc.startsWith("data:");
    const onPlaying = (event: Event) => {
      if (isSong(event.target)) channel?.postMessage("playing");
    };
    const onPause = (event: Event) => {
      const audio = audioRef.current;
      if (!isSong(event.target) || !audio || audio.ended || userPausedRef.current) return;
      if (performance.now() - resumedAtRef.current < TAKEN_AGAIN_MS) giveUp();
    };
    if (channel) channel.onmessage = () => !audioRef.current?.paused && giveUp();
    // Media events don't bubble
    document.addEventListener("playing", onPlaying, true);
    document.addEventListener("pause", onPause, true);
    return () => {
      channel?.close();
      document.removeEventListener("playing", onPlaying, true);
      document.removeEventListener("pause", onPause, true);
    };
  }, [audioRef, setIsPlaying, userPausedRef, wasInterruptedRef]);

  useEffect(() => {
    type AudioSessionLike = {
      type: string;
      state?: string;
      addEventListener?: (event: string, listener: () => void) => void;
      removeEventListener?: (event: string, listener: () => void) => void;
    };
    const navWithAudioSession = navigator as Navigator & {
      audioSession?: AudioSessionLike;
    };

    const ensurePlaybackAudioSession = () => {
      try {
        if (
          navWithAudioSession.audioSession &&
          navWithAudioSession.audioSession.type !== "playback"
        ) {
          navWithAudioSession.audioSession.type = "playback";
        }
      } catch {
        // Ignore on browsers without AudioSession API
      }
    };

    ensurePlaybackAudioSession();

    let retryTimers: ReturnType<typeof setTimeout>[] = [];
    const clearRetryTimers = () => {
      for (const id of retryTimers) clearTimeout(id);
      retryTimers = [];
    };

    const attemptResumePlay = () => {
      ensurePlaybackAudioSession();
      const audio = audioRef.current;
      if (
        audio &&
        wasInterruptedRef.current &&
        !userPausedRef.current &&
        audio.paused &&
        audio.src
      ) {
        resumedAtRef.current = performance.now();
        audio.play().catch(() => {
          // Keep wasInterruptedRef true so staggered retry or visibilitychange can resume
        });
      }
    };

    const tryResumeAfterInterruption = () => {
      clearRetryTimers();
      attemptResumePlay();
      retryTimers.push(setTimeout(attemptResumePlay, 450));
      retryTimers.push(setTimeout(attemptResumePlay, 1200));
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState && document.visibilityState !== "visible") {
        return;
      }
      tryResumeAfterInterruption();
    };

    const onAudioSessionStateChange = () => {
      const state = navWithAudioSession.audioSession?.state;
      if (state !== "interrupted") {
        tryResumeAfterInterruption();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);
    window.addEventListener("pageshow", onVisibilityOrFocus);
    navWithAudioSession.audioSession?.addEventListener?.(
      "statechange",
      onAudioSessionStateChange
    );
    return () => {
      clearRetryTimers();
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
      window.removeEventListener("pageshow", onVisibilityOrFocus);
      navWithAudioSession.audioSession?.removeEventListener?.(
        "statechange",
        onAudioSessionStateChange
      );
    };
  }, [audioRef, userPausedRef, wasInterruptedRef]);
}

interface UseMediaSessionOptions {
  currentTrack: Track | null;
  currentTrackRef: MutableRefObject<Track | null>;
  isPlaying: boolean;
  duration: number;
  currentTimeRef: MutableRefObject<number>;
  playbackRate: number;
  ytEmbedTrack: Track | null;
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  userPausedRef: MutableRefObject<boolean>;
  wasInterruptedRef: MutableRefObject<boolean>;
  setIsPlaying: (playing: boolean) => void;
  sendYtCommand: (command: string, args?: unknown[]) => void;
  handleNext: () => void;
  handlePrev: () => void;
  handleSeek: (time: number) => void;
  handleTogglePlay: () => Promise<void> | void;
  cancelPreloadAndCrossfade: () => void;
  reportPlayRejection: (error: unknown, trackId?: string) => void;
}

/**
 * Manages lock-screen metadata, playbackState, position sync, and hardware
 * MediaSession controls via stable refs so bindings survive track changes.
 */
export function useMediaSession({
  currentTrack,
  currentTrackRef,
  isPlaying,
  duration,
  currentTimeRef,
  playbackRate,
  ytEmbedTrack,
  audioRef,
  userPausedRef,
  wasInterruptedRef,
  setIsPlaying,
  sendYtCommand,
  handleNext,
  handlePrev,
  handleSeek,
  handleTogglePlay,
  cancelPreloadAndCrossfade,
  reportPlayRejection,
}: UseMediaSessionOptions) {
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    if (!currentTrack) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
      return;
    }

    let cancelled = false;
    const active = currentTrack;
    const applyMetadata = (artSrc: string) => {
      if (cancelled) return;
      const artwork: MediaImage[] = artSrc
        ? [
            {
              src: artSrc,
              sizes: active.source === "youtube" ? "1280x720" : "1000x1000",
            },
          ]
        : [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          ];

      navigator.mediaSession.metadata = new MediaMetadata({
        title: active.title,
        artist: active.artist,
        album: active.album || "Pulse",
        artwork,
      });
    };

    const initialArt =
      active.image?.trim() ||
      (active.source === "youtube" && active.id
        ? `https://i.ytimg.com/vi/${active.id}/hqdefault.jpg`
        : "");
    applyMetadata(initialArt);
    void getMediaSessionArtworkUrl(active).then((resolvedArt) => {
      if (
        !cancelled &&
        resolvedArt &&
        resolvedArt !== initialArt &&
        !resolvedArt.startsWith("blob:")
      ) {
        applyMetadata(resolvedArt);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    // A locked phone may draw this late, when the next song is already playing: ask the player itself
    const audio = audioRef.current;
    const playing = isPlaying || Boolean(!ytEmbedTrack && audio?.src && !audio.paused);
    navigator.mediaSession.playbackState = currentTrackRef.current ? (playing ? "playing" : "paused") : "none";
  }, [audioRef, currentTrack, currentTrackRef, isPlaying, ytEmbedTrack]);

  const handlersRef = useRef({
    ytEmbedTrack,
    sendYtCommand,
    handleNext,
    handlePrev,
    handleSeek,
    handleTogglePlay,
    cancelPreloadAndCrossfade,
    reportPlayRejection,
  });

  useEffect(() => {
    handlersRef.current = {
      ytEmbedTrack,
      sendYtCommand,
      handleNext,
      handlePrev,
      handleSeek,
      handleTogglePlay,
      cancelPreloadAndCrossfade,
      reportPlayRejection,
    };
  }, [
    ytEmbedTrack,
    sendYtCommand,
    handleNext,
    handlePrev,
    handleSeek,
    handleTogglePlay,
    cancelPreloadAndCrossfade,
    reportPlayRejection,
  ]);

  const registerMediaSessionActions = useCallback(() => {
    if (!("mediaSession" in navigator)) return;

    const safeSetAction = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported MediaSession actions on older mobile browsers
      }
    };

    safeSetAction("play", () => {
      const h = handlersRef.current;
      userPausedRef.current = false;
      wasInterruptedRef.current = false;
      try {
        const navAudio = navigator as Navigator & {
          audioSession?: { type?: string };
        };
        if (navAudio.audioSession && navAudio.audioSession.type !== "playback") {
          navAudio.audioSession.type = "playback";
        }
      } catch {
        // Ignore on browsers without AudioSession API
      }
      navigator.mediaSession.playbackState = "playing";
      if (h.ytEmbedTrack) {
        h.sendYtCommand("playVideo");
        setIsPlaying(true);
      } else if (!audioRef.current?.src) {
        void h.handleTogglePlay();
      } else {
        const audio = audioRef.current;
        audio.muted = false;
        audio.volume = 1;
        const pos = audio.currentTime || 0;
        if (audio.readyState < 2) {
          audio.load();
          if (pos > 0) {
            const onReady = () => {
              audio.removeEventListener("loadedmetadata", onReady);
              try {
                audio.currentTime = pos;
              } catch {
                // Ignore transient seek errors
              }
            };
            audio.addEventListener("loadedmetadata", onReady);
          }
        } else if (pos > 0.1) {
          try {
            audio.currentTime = Math.max(0, pos - 0.05);
          } catch {
            // Ignore transient seek errors
          }
        }
        audio.play().catch((error: unknown) => {
          h.reportPlayRejection(error, currentTrackRef.current?.id);
        });
      }
    });

    safeSetAction("pause", () => {
      const h = handlersRef.current;
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      navigator.mediaSession.playbackState = "paused";
      if (h.ytEmbedTrack) {
        h.sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        // Two songs play during a crossfade: stop the incoming one too
        audioRef.current?.pause();
        h.cancelPreloadAndCrossfade();
      }
    });

    safeSetAction("stop", () => {
      const h = handlersRef.current;
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      if (h.ytEmbedTrack) {
        h.sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        h.cancelPreloadAndCrossfade();
        audioRef.current?.pause();
        setIsPlaying(false);
      }
    });

    // Clear 10s skip handlers first and register track skip handlers so lockscreen
    // shows Previous / Next track instead of +/-10s skip buttons.
    safeSetAction("seekbackward", null);
    safeSetAction("seekforward", null);
    safeSetAction("nexttrack", () => {
      handlersRef.current.handleNext();
    });
    safeSetAction("previoustrack", () => {
      handlersRef.current.handlePrev();
    });
    safeSetAction("seekto", (details) => {
      if (typeof details.seekTime === "number") {
        handlersRef.current.handleSeek(details.seekTime);
      }
    });
  }, [audioRef, currentTrackRef, setIsPlaying, userPausedRef, wasInterruptedRef]);

  useEffect(() => {
    registerMediaSessionActions();
  }, [registerMediaSessionActions, currentTrack?.id, isPlaying]);

  useEffect(() => {
    if (
      !("mediaSession" in navigator) ||
      typeof navigator.mediaSession.setPositionState !== "function"
    ) {
      return;
    }
    const effectiveDur = duration || currentTrack?.duration || 0;
    const pos = Math.min(effectiveDur, Math.max(0, currentTimeRef.current));
    if (effectiveDur > 0 && pos <= effectiveDur) {
      try {
        navigator.mediaSession.setPositionState({
          duration: effectiveDur,
          playbackRate,
          position: pos,
        });
      } catch {
        // Ignore browsers that reject transient position states
      }
    }
  }, [currentTimeRef, duration, currentTrack, playbackRate, isPlaying]);
}
