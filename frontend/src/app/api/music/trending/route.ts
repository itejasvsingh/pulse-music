import { NextResponse } from "next/server";
import { getTrendingCharts, parseTrendingTab } from "@/lib/trending-charts";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tab = parseTrendingTab(searchParams.get("tab"));

  try {
    const payload = await getTrendingCharts(tab);
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load trending charts";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
