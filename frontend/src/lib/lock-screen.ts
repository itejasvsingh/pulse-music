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
