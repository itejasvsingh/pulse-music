import { NextResponse } from "next/server";
import { searchYouTube } from "@/lib/music-providers";
import {
  deduplicateTracksByTitleArtist,
  RAW_SPOTIFY_LIKED_QUERIES,
  resolveTrackQueriesToYouTube,
  SPOTIFY_LIKED_PLAYLIST_KEY,
  SPOTIFY_LIKED_PLAYLIST_TITLE,
} from "@/lib/spotify-liked-seed";
import { PRE_RESOLVED_SPOTIFY_LIKED_TRACKS } from "@/lib/spotify-liked-seed-tracks";
import type { Track } from "@/lib/types";

export const maxDuration = 60;

interface CachedSeedPayload {
  playlistKey: string;
  title: string;
  tracks: Track[];
  matchedCount: number;
  totalCount: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
let cachedPayload: { data: CachedSeedPayload; expiresAt: number } | null = null;

export async function GET() {
  if (cachedPayload && Date.now() < cachedPayload.expiresAt) {
    return NextResponse.json(cachedPayload.data);
  }

  try {
    const tracks =
      PRE_RESOLVED_SPOTIFY_LIKED_TRACKS.length > 0
        ? deduplicateTracksByTitleArtist(PRE_RESOLVED_SPOTIFY_LIKED_TRACKS)
        : await resolveTrackQueriesToYouTube(
            RAW_SPOTIFY_LIKED_QUERIES,
            (q) => searchYouTube(q),
            4
          );

    const data: CachedSeedPayload = {
      playlistKey: SPOTIFY_LIKED_PLAYLIST_KEY,
      title: SPOTIFY_LIKED_PLAYLIST_TITLE,
      tracks,
      matchedCount: tracks.length,
      totalCount: RAW_SPOTIFY_LIKED_QUERIES.length,
    };

    cachedPayload = {
      data,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };

    return NextResponse.json(data);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to seed Spotify Liked Songs";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
