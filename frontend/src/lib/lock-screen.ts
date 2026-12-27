import { isAppleMobile } from "./platform";

/**
 * Tells the lock screen whether music plays. iPhones see that for themselves, and must not be told
 * "playing": from iOS 27 on, that makes the lock screen's bar impossible to drag.
 */
export function showPlaybackState(state: MediaSessionPlaybackState): void {
  if (!("mediaSession" in navigator)) return;
  if (state === "playing" && isAppleMobile()) return;
  navigator.mediaSession.playbackState = state;
}

/** Moves the lock screen's progress bar. In seconds. */
export function showOnLockScreen(position: number, duration: number, playbackRate: number): void {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
  if (!(duration > 0)) return;
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: playbackRate || 1,
      position: Math.min(duration, Math.max(0, position || 0)),
    });
  } catch {
    // Some browsers reject this while a song is changing
  }
}
