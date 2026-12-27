import { NextResponse } from "next/server";
import { getDiscoverHome } from "@/lib/ytmusic-discover";

export async function GET() {
  try {
    const feed = await getDiscoverHome();
    return NextResponse.json(feed, {
      headers: {
        "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load home feed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
