import { NextRequest, NextResponse } from "next/server";
import { getDiscoverPlaylist } from "@/lib/ytmusic-discover";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      { error: "Missing playlist 'id'" },
      { status: 400 }
    );
  }
  try {
    const data = await getDiscoverPlaylist(id);
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=3600",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load playlist";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
