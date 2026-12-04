import { NextRequest, NextResponse } from "next/server";
import {
  getSaavnStream,
  getYouTubeStream,
  searchSaavn,
} from "@/lib/music-providers";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";
  const title = searchParams.get("title")?.trim() ?? "";
  const artist = searchParams.get("artist")?.trim() ?? "";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  try {
    if (source === "saavn") {
      const url = await getSaavnStream(id);
      return NextResponse.json({ id, source, url });
    }

    if (source === "youtube") {
      try {
        const url = await getYouTubeStream(id);
        return NextResponse.json({ id, source, url });
      } catch (ytErr) {
        // Fallback: try matching the song on Saavn for native <audio> playback
        const query = [title, artist].filter(Boolean).join(" ").trim();
        if (query) {
          try {
            const matches = await searchSaavn(query, 3);
            const best = matches.find((m) => Boolean(m.streamUrl));
            if (best?.streamUrl) {
              return NextResponse.json({
                id,
                source: "saavn-fallback",
                url: best.streamUrl,
              });
            }
          } catch {
            // Fall through to 502
          }
        }
        throw ytErr;
      }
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
