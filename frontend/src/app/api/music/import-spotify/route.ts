import { NextRequest, NextResponse } from "next/server";
import { searchYouTube } from "@/lib/music-providers";
import {
  extractSpotifyPlaylistIds,
  fetchPublicSpotifyPlaylist,
  resolveSpotifyTracksToYouTube,
} from "@/lib/spotify-public";
import type { Track } from "@/lib/types";

export const maxDuration = 60;

interface ResolvedSpotifyPlaylistPayload {
  id: string;
  playlistKey: string;
  title: string;
  image: string;
  tracks: Track[];
  matchedCount: number;
  totalCount: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const playlistCache = new Map<
  string,
  { data: ResolvedSpotifyPlaylistPayload; expiresAt: number }
>();

async function resolveSingleSpotifyPlaylist(
  playlistId: string
): Promise<ResolvedSpotifyPlaylistPayload> {
  const cached = playlistCache.get(playlistId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const parsed = await fetchPublicSpotifyPlaylist(playlistId);
  const tracks = await resolveSpotifyTracksToYouTube(
    parsed.tracks.slice(0, 60),
    (q) => searchYouTube(q),
    4
  );

  const payload: ResolvedSpotifyPlaylistPayload = {
    id: playlistId,
    playlistKey: `spotify_${playlistId}`,
    title: parsed.title,
    image: parsed.image,
    tracks,
    matchedCount: tracks.length,
    totalCount: parsed.tracks.length,
  };

  playlistCache.set(playlistId, {
    data: payload,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return payload;
}

async function handleRequest(playlistIds: string[]) {
  try {
    const settled = await Promise.allSettled(
      playlistIds.map((id) => resolveSingleSpotifyPlaylist(id))
    );

    const playlists: ResolvedSpotifyPlaylistPayload[] = [];
    const errors: string[] = [];
    for (const res of settled) {
      if (res.status === "fulfilled") {
        playlists.push(res.value);
      } else {
        errors.push(
          res.reason instanceof Error ? res.reason.message : "Import failed"
        );
      }
    }

    if (playlists.length === 0) {
      return NextResponse.json(
        { error: errors[0] || "Could not import Spotify playlist" },
        { status: 502 }
      );
    }

    const first = playlists[0];
    return NextResponse.json({
      ...(playlistIds.length === 1 ? first : {}),
      playlists,
      ...(errors.length > 0 ? { warnings: errors } : {}),
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to import Spotify playlist";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const raw =
    searchParams.get("ids") ||
    searchParams.get("id") ||
    searchParams.get("url") ||
    "";
  const playlistIds = extractSpotifyPlaylistIds(raw);
  return handleRequest(playlistIds);
}

export async function POST(request: NextRequest) {
  let body: { url?: string; urls?: string[]; id?: string; ids?: string[] } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const input = body.ids ?? body.urls ?? body.id ?? body.url ?? null;
  const playlistIds = extractSpotifyPlaylistIds(input);
  return handleRequest(playlistIds);
}
