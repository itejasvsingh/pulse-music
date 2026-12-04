import { NextRequest, NextResponse } from "next/server";
import { getSaavnRelated, getYouTubeRelated } from "@/lib/music-providers";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  try {
    if (source === "saavn") {
      const tracks = await getSaavnRelated(id, 15);
      return NextResponse.json({ id, source, tracks });
    }

    if (source === "youtube") {
      const tracks = await getYouTubeRelated(id);
      return NextResponse.json({ id, source, tracks });
    }

    return NextResponse.json(
      { error: "Invalid source; expected saavn or youtube" },
      { status: 400 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Related tracks lookup failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
