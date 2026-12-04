import { NextResponse } from "next/server";
import { getHomeFeed } from "@/lib/deezer";

export async function GET() {
  try {
    const feed = await getHomeFeed();
    return NextResponse.json(feed);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load home feed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
