import { NextRequest, NextResponse } from "next/server";
import { getSaavnStream, getYouTubeStream } from "@/lib/music-providers";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  try {
    if (source === "saavn") {
      const url = await getSaavnStream(id);
      return NextResponse.json({ id, source, url });
    }

    if (source === "youtube") {
      const url = await getYouTubeStream(id);
      return NextResponse.json({ id, source, url });
    }

    return NextResponse.json(
      { error: "Invalid source; expected saavn or youtube" },
      { status: 400 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Stream extraction failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
