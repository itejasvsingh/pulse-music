import { NextRequest, NextResponse } from "next/server";
import {
  findStrictSaavnMatch,
  getSaavnStream,
  getYouTubeStream,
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
  const duration = Number(searchParams.get("duration")) || 0;
  const preferSaavnFallback = searchParams.get("preferSaavnFallback") === "1";
  const mode = searchParams.get("mode") === "download" ? "download" : "stream";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  // Direct middleman proxy to Render /api/audio/{id}?mode=stream|download
  const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
  if (source === "youtube" && !preferSaavnFallback && backendUrl) {
    try {
      const secret = process.env.PULSE_API_SECRET?.trim() ?? "";
      const headers: Record<string, string> = {};
      if (secret) headers["x-pulse-secret"] = secret;
      const range = request.headers.get("range");
      if (range) headers["range"] = range;

      const target = `${backendUrl}/api/audio/${encodeURIComponent(id)}?mode=${mode}&title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`;
      const upstream = await fetch(target, {
        headers,
        signal: AbortSignal.timeout(55_000),
      });

      if ((upstream.ok || upstream.status === 206) && upstream.body) {
        const respHeaders = new Headers();
        for (const h of [
          "content-type",
          "content-length",
          "content-range",
          "accept-ranges",
          "content-disposition",
          "x-pulse-source",
          "x-pulse-mode",
        ]) {
          const val = upstream.headers.get(h);
          if (val) respHeaders.set(h, val);
        }
        if (!respHeaders.has("content-type")) {
          respHeaders.set("content-type", "audio/mp4");
        }
        if (!respHeaders.has("accept-ranges")) {
          respHeaders.set("accept-ranges", "bytes");
        }
        return new Response(upstream.body, {
          status: upstream.status,
          headers: respHeaders,
        });
      }
    } catch {
      // Fall through to Piped / strict Saavn fallback below
    }
  }

  const cacheKey = `${source}:${id}:${
    source === "saavn" || preferSaavnFallback ? quality : "default"
  }${preferSaavnFallback ? ":saavn-fallback" : ""}`;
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
      if (!preferSaavnFallback) {
        try {
          const url = await getYouTubeStream(id);
          setCached(cacheKey, url, "youtube");
          return NextResponse.json({ id, source, url, cached: false });
        } catch (ytErr) {
          // Fall through to strict Saavn match below
          if (!title) throw ytErr;
        }
      }

      // Strict Saavn fallback: only use if title, artist & duration (±5s) closely match
      if (title) {
        const matchedUrl = await findStrictSaavnMatch(
          title,
          artist,
          duration,
          quality
        );
        if (matchedUrl) {
          setCached(cacheKey, matchedUrl, "saavn-fallback");
          return NextResponse.json({
            id,
            source: "saavn-fallback",
            url: matchedUrl,
            cached: false,
          });
        }
      }

      throw new Error("No playable stream found for YouTube track");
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
