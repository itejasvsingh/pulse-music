import { NextResponse } from "next/server";
import { getDiscoverHomeFeed } from "@/lib/discover";

export async function GET() {
  try {
    const feed = await getDiscoverHomeFeed();
    return NextResponse.json(feed);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load home feed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
