import { NextRequest, NextResponse } from "next/server";
import { isExactTrackMatch } from "@/lib/matcher";
import {
  extractYouTubeUrlId,
  getYouTubeTrackById,
  searchSaavn,
  searchYouTube,
} from "@/lib/music-providers";
import { parseSearchQuerySource } from "@/lib/search-filter";
import type { Track } from "@/lib/types";

function interleaveTracks(a: Track[], b: Track[]): Track[] {
  const merged: Track[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (i < a.length) merged.push(a[i]);
    if (i < b.length) merged.push(b[i]);
  }
  return merged;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawQuery = searchParams.get("q")?.trim() ?? "";
  const requestedSource = searchParams.get("source") ?? "all";
  const ytFilter =
    searchParams.get("ytFilter") === "videos" ? "videos" : "music_songs";

  if (!rawQuery) {
    return NextResponse.json(
      { error: "Missing search query 'q'" },
      { status: 400 }
    );
  }

  const parsed =
    requestedSource === "all"
      ? parseSearchQuerySource(rawQuery)
      : { cleanQuery: rawQuery, source: requestedSource };
  const query = parsed.cleanQuery;
  const source = parsed.source;

  try {
    const directYtId = extractYouTubeUrlId(query);
    if (directYtId) {
      try {
        const track = await getYouTubeTrackById(directYtId);
        return NextResponse.json({ query, source: "youtube", tracks: [track] });
      } catch (err) {
        // Any 11-letter word looks like a video id: "radioactive" is a search, not a video
        if (directYtId !== query) throw err;
      }
    }

    if (source === "saavn") {
      const tracks = await searchSaavn(query, 20);
      return NextResponse.json({ query, source, tracks });
    }

    if (source === "youtube") {
      const tracks = await searchYouTube(query, ytFilter);
      return NextResponse.json({ query, source, tracks });
    }

    if (source === "all") {
      // Allow the primary search and a bounded standard-video fallback to finish.
      const ytTimeoutMs = 7000;
      const ytWithTimeout = Promise.race([
        searchYouTube(query, ytFilter),
        new Promise<Track[]>((_, reject) =>
          setTimeout(
            () => reject(new Error("YouTube search timed out")),
            ytTimeoutMs
          )
        ),
      ]);
      const [saavnRes, ytRes] = await Promise.allSettled([
        searchSaavn(query, 12),
        ytWithTimeout,
      ]);
      const saavnTracks =
        saavnRes.status === "fulfilled" ? saavnRes.value : [];
      const ytTracks = ytRes.status === "fulfilled" ? ytRes.value : [];

      // One provider answering "nothing found" is an answer. Both failing is an error.
      if (saavnRes.status === "rejected" && ytRes.status === "rejected") {
        return NextResponse.json(
          { error: "Both music providers failed to return results" },
          { status: 502 }
        );
      }

      const saavnWithFallback = saavnTracks.map((sv) => {
        const matchYt = ytTracks.find((yt) => isExactTrackMatch(sv, yt));
        return matchYt ? { ...sv, fallbackTrack: matchYt } : sv;
      });
      const dedupedYt = ytTracks.filter(
        (yt) => !saavnTracks.some((sv) => isExactTrackMatch(sv, yt))
      );
      const tracks = interleaveTracks(saavnWithFallback, dedupedYt);
      return NextResponse.json({ query, source, tracks });
    }

    return NextResponse.json(
      { error: "Invalid source; expected saavn, youtube, or all" },
      { status: 400 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Search failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
