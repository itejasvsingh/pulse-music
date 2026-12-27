import { NextRequest, NextResponse } from "next/server";
import { ytMusic } from "@/lib/ytmusic-client";

/** Artists and albums matching a search. Songs come from /api/music/search. */
export async function GET(request: NextRequest) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!query) {
    return NextResponse.json({ error: "Missing search query 'q'" }, { status: 400 });
  }
  try {
    return NextResponse.json(await ytMusic.artistsAndAlbums(query), {
      headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Search failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
