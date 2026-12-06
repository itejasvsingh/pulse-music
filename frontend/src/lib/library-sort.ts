import type { TrackSource } from "./types.ts";

export type LibrarySortKey =
  | "dateAdded"
  | "title"
  | "artist"
  | "duration"
  | "provider";

export interface SortableTrackLike {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  addedAt?: number;
  downloadedAt?: number;
}

export function filterAndSortTracks<T extends SortableTrackLike>(
  items: T[],
  query: string,
  sortBy: LibrarySortKey
): T[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.artist.toLowerCase().includes(q) ||
          (item.album ?? "").toLowerCase().includes(q)
      )
    : [...items];

  if (sortBy === "dateAdded") {
    return filtered.sort((a, b) => {
      const aTime = a.addedAt ?? a.downloadedAt ?? 0;
      const bTime = b.addedAt ?? b.downloadedAt ?? 0;
      return bTime - aTime;
    });
  }

  if (sortBy === "title") {
    return filtered.sort((a, b) => a.title.localeCompare(b.title));
  }

  if (sortBy === "artist") {
    return filtered.sort(
      (a, b) =>
        a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title)
    );
  }

  if (sortBy === "duration") {
    return filtered.sort(
      (a, b) => (a.duration ?? 0) - (b.duration ?? 0) || a.title.localeCompare(b.title)
    );
  }

  // provider
  return filtered.sort(
    (a, b) =>
      a.source.localeCompare(b.source) || a.title.localeCompare(b.title)
  );
}
