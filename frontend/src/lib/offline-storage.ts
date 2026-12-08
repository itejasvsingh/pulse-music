export interface PlaylistOfflineBreakdownItem {
  playlistId: string;
  name: string;
  trackCount: number;
  bytes: number;
  trackIds: string[];
}

export function computePlaylistOfflineBreakdown(
  playlists: Array<{ id?: string | number; name: string; trackIds: string[] }>,
  offlineBytesById: Map<string, number>
): PlaylistOfflineBreakdownItem[] {
  const items: PlaylistOfflineBreakdownItem[] = [];
  for (const pl of playlists) {
    if (pl.id === undefined || pl.id === null) continue;
    const seen = new Set<string>();
    const downloadedIds: string[] = [];
    let bytes = 0;
    for (const id of pl.trackIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const size = offlineBytesById.get(id);
      if (size !== undefined) {
        downloadedIds.push(id);
        bytes += size;
      }
    }
    if (downloadedIds.length > 0) {
      items.push({
        playlistId: String(pl.id),
        name: pl.name,
        trackCount: downloadedIds.length,
        bytes,
        trackIds: downloadedIds,
      });
    }
  }
  return items.sort((a, b) => b.bytes - a.bytes);
}
