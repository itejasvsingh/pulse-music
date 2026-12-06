/**
 * Determines whether an offline track's cached audio/artwork should be deleted
 * from IndexedDB after removal from a playlist, based on whether it is still
 * referenced by Likes or any other remaining playlist.
 */
export function shouldDeleteOfflineTrack(
  trackId: string,
  refs: {
    likedIds: Set<string>;
    remainingPlaylistTrackIds: Set<string>;
  }
): boolean {
  if (!trackId) return false;
  if (refs.likedIds.has(trackId)) return false;
  if (refs.remainingPlaylistTrackIds.has(trackId)) return false;
  return true;
}
