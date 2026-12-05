import { NextRequest, NextResponse } from "next/server";
import { cleanLyricsQuery } from "@/lib/lyrics";

interface LrclibItem {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

const LRCLIB_HEADERS = {
  "User-Agent": "PulseMusicPWA/1.0",
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawTitle = searchParams.get("title")?.trim() ?? "";
  const rawArtist = searchParams.get("artist")?.trim() ?? "";
  const duration = Math.round(Number(searchParams.get("duration")) || 0);

  if (!rawTitle) {
    return NextResponse.json({ error: "Missing 'title'" }, { status: 400 });
  }

  const { trackName, artistName } = cleanLyricsQuery(rawTitle, rawArtist);

  try {
    const getUrl = new URL("https://lrclib.net/api/get");
    getUrl.searchParams.set("track_name", trackName);
    if (artistName) getUrl.searchParams.set("artist_name", artistName);
    if (duration > 0) getUrl.searchParams.set("duration", String(duration));

    const res = await fetch(getUrl.toString(), {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const data = (await res.json()) as LrclibItem;
      if (data.syncedLyrics || data.plainLyrics || data.instrumental) {
        return NextResponse.json({
          syncedLyrics: data.syncedLyrics ?? null,
          plainLyrics: data.plainLyrics ?? null,
          instrumental: Boolean(data.instrumental),
        });
      }
    }

    // Fallback once to LRCLIB search
    const searchUrl = new URL("https://lrclib.net/api/search");
    searchUrl.searchParams.set(
      "q",
      artistName ? `${trackName} ${artistName}` : trackName
    );
    const searchRes = await fetch(searchUrl.toString(), {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(8000),
    });

    if (searchRes.ok) {
      const list = (await searchRes.json()) as LrclibItem[];
      if (Array.isArray(list) && list.length > 0) {
        const best =
          list.find((item) => Boolean(item.syncedLyrics)) ??
          list.find((item) => Boolean(item.plainLyrics)) ??
          list[0];
        return NextResponse.json({
          syncedLyrics: best.syncedLyrics ?? null,
          plainLyrics: best.plainLyrics ?? null,
          instrumental: Boolean(best.instrumental),
        });
      }
    }

    return NextResponse.json({
      syncedLyrics: null,
      plainLyrics: null,
      instrumental: false,
    });
  } catch {
    return NextResponse.json({
      syncedLyrics: null,
      plainLyrics: null,
      instrumental: false,
    });
  }
}
