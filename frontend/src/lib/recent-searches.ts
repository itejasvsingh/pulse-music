import type { Track } from "./types.ts";

export interface RecentSearch {
  key: string;
  title: string;
  subtitle: string;
  image?: string;
  target:
    | { type: "query"; query: string }
    | { type: "track"; track: Track }
    | { type: "artist" | "album"; id: string };
}

const STORAGE_KEY = "pulse_recent_searches";
const MAX_ENTRIES = 8;

/** Newest first. `replaces` drops the typed search once something from its results was picked. */
export function addRecentSearch(list: RecentSearch[], entry: RecentSearch, replaces?: string): RecentSearch[] {
  return [entry, ...list.filter((item) => item.key !== entry.key && item.key !== replaces)].slice(0, MAX_ENTRIES);
}

export const queryKey = (query: string) => `query:${query.trim().toLowerCase()}`;

export function readRecentSearches(): RecentSearch[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((item) => item?.key && item?.target) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearches(list: RecentSearch[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private browsing: they last until the page closes
  }
}
