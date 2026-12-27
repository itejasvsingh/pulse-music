import { NextRequest, NextResponse } from "next/server";
import { getPopularArtists } from "@/lib/popular-artists";
import { parseTrendingTab } from "@/lib/trending-charts";

/** Artists in the Top 50 for India or a language (?tab=hindi). */
export async function GET(request: NextRequest) {
  const tab = parseTrendingTab(new URL(request.url).searchParams.get("tab"));
  try {
    return NextResponse.json(
      { artists: await getPopularArtists(tab) },
      { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load artists";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
