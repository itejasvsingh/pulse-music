import { decodeHtml } from "./music-providers.ts";
import { pickStrictTrackMatch } from "./playlist-import.ts";
import type { Track } from "./types.ts";

export const DEFAULT_SPOTIFY_PLAYLIST_IDS = [
  "7m28QleWQtDVWWJ0t9QzRJ",
  "3iAkQBNdvmvmXJ5ppEoRYY",
] as const;

export interface SpotifyTrackMeta {
  title: string;
  artist: string;
  duration: number;
}

export interface ParsedSpotifyPlaylist {
  title: string;
  image: string;
  tracks: SpotifyTrackMeta[];
}

export function extractSpotifyPlaylistId(input?: string | null): string | null {
  const trimmed = input?.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9]{10,40}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "open.spotify.com") {
      const match = parsed.pathname.match(
        /^\/(?:embed\/)?playlist\/([a-zA-Z0-9]+)(?:\/)?$/
      );
      if (match?.[1]) return match[1];
    }
  } catch {
    // Fall through to regex check
  }

  const uriMatch = trimmed.match(/^spotify:playlist:([a-zA-Z0-9]+)$/i);
  return uriMatch?.[1] ?? null;
}

export function extractSpotifyPlaylistIds(
  inputs?: string | string[] | null
): string[] {
  const rawList: string[] = [];
  if (Array.isArray(inputs)) {
    for (const item of inputs) {
      if (typeof item === "string") rawList.push(item);
    }
  } else if (typeof inputs === "string" && inputs.trim()) {
    for (const part of inputs.split(",")) {
      if (part.trim()) rawList.push(part.trim());
    }
  }

  const ids = rawList
    .map((raw) => extractSpotifyPlaylistId(raw))
    .filter((id): id is string => Boolean(id));

  if (ids.length === 0) {
    return [...DEFAULT_SPOTIFY_PLAYLIST_IDS];
  }
  return Array.from(new Set(ids));
}

export function parseSpotifyEmbedNextData(html: string): ParsedSpotifyPlaylist {
  const nextDataMatch = html.match(
    /<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i
  );

  if (nextDataMatch?.[1]) {
    try {
      const json = JSON.parse(nextDataMatch[1]) as {
        props?: {
          pageProps?: {
            state?: {
              data?: {
                entity?: {
                  name?: string;
                  title?: string;
                  coverArt?: {
                    sources?: Array<{ url?: string; width?: number }>;
                  };
                  trackList?: Array<{
                    title?: string;
                    subtitle?: string;
                    duration?: number;
                  }>;
                };
              };
            };
          };
        };
      };

      const entity = json?.props?.pageProps?.state?.data?.entity;
      if (entity) {
        const title = decodeHtml(
          String(entity.name || entity.title || "Spotify Playlist")
        ).trim();
        const sources = entity.coverArt?.sources ?? [];
        const sortedSources = [...sources].sort(
          (a, b) => (b.width ?? 0) - (a.width ?? 0)
        );
        const image = sortedSources[0]?.url || "";
        const tracks: SpotifyTrackMeta[] = [];

        for (const item of entity.trackList ?? []) {
          const trackTitle = decodeHtml(String(item.title || "")).trim();
          if (!trackTitle) continue;
          const artist =
            decodeHtml(String(item.subtitle || "")).trim() || "Unknown";
          const rawDur = Number(item.duration ?? 0);
          const duration =
            rawDur > 1000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
          tracks.push({ title: trackTitle, artist, duration });
        }

        if (tracks.length > 0) {
          return { title, image, tracks };
        }
      }
    } catch {
      // Fall through to meta tag parser
    }
  }

  const ogTitle =
    html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1] ??
    "";
  const ogImage =
    html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1] ??
    "";

  return {
    title: decodeHtml(ogTitle).trim() || "Spotify Playlist",
    image: decodeHtml(ogImage).trim(),
    tracks: [],
  };
}

export async function fetchPublicSpotifyPlaylist(
  playlistId: string
): Promise<ParsedSpotifyPlaylist> {
  const embedUrl = `https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`;
  const res = await fetch(embedUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    throw new Error(`Spotify embed fetch failed (HTTP ${res.status})`);
  }

  const html = await res.text();
  const parsed = parseSpotifyEmbedNextData(html);
  if (parsed.tracks.length === 0) {
    throw new Error(`No tracks found for Spotify playlist ${playlistId}`);
  }
  return parsed;
}

export async function resolveSpotifyTracksToYouTube(
  sourceTracks: SpotifyTrackMeta[],
  searchFn: (query: string) => Promise<Track[]>,
  concurrency = 4
): Promise<Track[]> {
  const resolved = new Array<Track | null>(sourceTracks.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < sourceTracks.length) {
      const idx = cursor++;
      const src = sourceTracks[idx];
      const q = `${src.title} ${src.artist}`.trim();
      try {
        const candidates = await searchFn(q);
        const ytCandidates = candidates.filter((c) => c.source === "youtube");
        if (ytCandidates.length === 0) continue;

        const strict =
          src.duration > 0
            ? pickStrictTrackMatch(
                ytCandidates,
                src.title,
                src.artist,
                src.duration
              )
            : null;
        const winner = strict ?? ytCandidates[0];
        resolved[idx] = {
          id: winner.id,
          source: "youtube",
          title: src.title || winner.title,
          artist: src.artist || winner.artist,
          album: winner.album || "YouTube Music",
          image: winner.image,
          duration: winner.duration || src.duration || 0,
        };
      } catch {
        // Skip failed track resolution without aborting playlist
      }
    }
  }

  const workerCount = Math.min(concurrency, Math.max(1, sourceTracks.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return resolved.filter((t): t is Track => t !== null);
}
