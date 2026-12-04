import { NextRequest, NextResponse } from "next/server";
import { getGenreTracks } from "@/lib/deezer";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json({ error: "Missing genre 'id'" }, { status: 400 });
  }
  try {
    const tracks = await getGenreTracks(id);
    return NextResponse.json({ id, tracks });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load genre tracks";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
