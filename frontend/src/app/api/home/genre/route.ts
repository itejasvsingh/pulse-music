import { NextRequest, NextResponse } from "next/server";
import { getDiscoverMood } from "@/lib/ytmusic-discover";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const params = searchParams.get("params")?.trim() || undefined;
  if (!id) {
    return NextResponse.json({ error: "Missing genre 'id'" }, { status: 400 });
  }
  try {
    const data = await getDiscoverMood(id, params);
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load category";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
