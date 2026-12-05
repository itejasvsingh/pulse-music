import { isStrictTrackMatch } from "./matcher.ts";
import type { Track } from "./types.ts";

export type ParsedPlaylistLink =
  | { provider: "spotify"; id: string }
  | { provider: "youtube"; id: string };

export function parsePlaylistUrl(rawUrl: string): ParsedPlaylistLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "open.spotify.com") {
    const match = parsed.pathname.match(/^\/playlist\/([a-zA-Z0-9]+)(?:\/)?$/);
    if (match?.[1]) {
      return { provider: "spotify", id: match[1] };
    }
    return null;
  }

  if (
    host === "music.youtube.com" ||
    host === "youtube.com" ||
    host === "m.youtube.com"
  ) {
    const listId = parsed.searchParams.get("list")?.trim();
    if (
      listId &&
      /^[a-zA-Z0-9_-]{8,}$/.test(listId) &&
      (parsed.pathname === "/playlist" || parsed.pathname === "/watch")
    ) {
      return { provider: "youtube", id: listId };
    }
    return null;
  }

  return null;
}

export function pickStrictTrackMatch(
  candidates: Track[],
  title: string,
  artist: string,
  durationSeconds: number
): Track | null {
  for (const c of candidates) {
    if (isStrictTrackMatch(c, title, artist, durationSeconds)) {
      return c;
    }
  }
  return null;
}
