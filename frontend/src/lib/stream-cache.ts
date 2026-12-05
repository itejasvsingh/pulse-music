export const STREAM_CACHE_MAX_TRACKS = 12;
export const STREAM_CACHE_MAX_BYTES = 120 * 1024 * 1024; // 120 MB

export function selectStreamCacheEvictions<
  T extends { trackId: string; lastPlayedAt: number; sizeBytes: number }
>(
  records: T[],
  maxTracks = STREAM_CACHE_MAX_TRACKS,
  maxBytes = STREAM_CACHE_MAX_BYTES
): string[] {
  const sorted = [...records].sort((a, b) => a.lastPlayedAt - b.lastPlayedAt);
  let totalBytes = sorted.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
  let count = sorted.length;
  const toDelete: string[] = [];
  for (const item of sorted) {
    if (count <= maxTracks && totalBytes <= maxBytes) {
      break;
    }
    toDelete.push(item.trackId);
    count -= 1;
    totalBytes -= item.sizeBytes || 0;
  }
  return toDelete;
}
