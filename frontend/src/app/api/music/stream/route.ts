import { NextRequest, NextResponse } from "next/server";
import {
  getSaavnStream,
  getYouTubeStream,
  searchSaavn,
} from "@/lib/music-providers";

interface CachedStream {
  url: string;
  source: string;
  expiresAt: number;
}

const STREAM_CACHE_TTL_MS = 25 * 60 * 1000;
const serverStreamCache = new Map<string, CachedStream>();

function getCached(key: string): CachedStream | null {
  const entry = serverStreamCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    serverStreamCache.delete(key);
    return null;
  }
  return entry;
}

function setCached(key: string, url: string, source: string) {
  const now = Date.now();
  for (const [k, v] of serverStreamCache) {
    if (now >= v.expiresAt) serverStreamCache.delete(k);
  }
  serverStreamCache.set(key, {
    url,
    source,
    expiresAt: now + STREAM_CACHE_TTL_MS,
  });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";
  const quality =
    searchParams.get("quality") === "320kbps" ? "320kbps" : "160kbps";
  const title = searchParams.get("title")?.trim() ?? "";
  const artist = searchParams.get("artist")?.trim() ?? "";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  const cacheKey = `${source}:${id}:${source === "saavn" ? quality : "default"}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json({ id, source: cached.source, url: cached.url, cached: true });
  }

  try {
    if (source === "saavn") {
      const url = await getSaavnStream(id, quality);
      setCached(cacheKey, url, "saavn");
      return NextResponse.json({ id, source, url, cached: false });
    }

    if (source === "youtube") {
      try {
        const url = await getYouTubeStream(id);
        setCached(cacheKey, url, "youtube");
        return NextResponse.json({ id, source, url, cached: false });
      } catch (ytErr) {
        // Fallback: try matching the song on Saavn for native <audio> playback
        const query = [title, artist].filter(Boolean).join(" ").trim();
        if (query) {
          try {
            const matches = await searchSaavn(query, 3);
            const best = matches.find(
              (m) => Boolean(m.streamUrl160 || m.streamUrl)
            );
            const bestUrl =
              quality === "320kbps"
                ? best?.streamUrl320 || best?.streamUrl
                : best?.streamUrl160 || best?.streamUrl;
            if (bestUrl) {
              setCached(cacheKey, bestUrl, "saavn-fallback");
              return NextResponse.json({
                id,
                source: "saavn-fallback",
                url: bestUrl,
                cached: false,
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
