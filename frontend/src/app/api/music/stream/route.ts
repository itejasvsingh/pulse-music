import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSaavnStream } from "@/lib/music-providers";

export const maxDuration = 60;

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
  const mode = searchParams.get("mode") === "download" ? "download" : "stream";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  // Strict YouTube-only signed direct URL for Render middleman (zero Vercel proxy hop)
  if (source === "youtube") {
    const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
    const secret = process.env.PULSE_API_SECRET?.trim() ?? "";

    if (!backendUrl || !secret) {
      return NextResponse.json(
        {
          error: !backendUrl
            ? "YouTube backend is not configured (missing YTDLP_BACKEND_URL)"
            : "YouTube backend secret is not configured (missing PULSE_API_SECRET)",
        },
        { status: 503 }
      );
    }

    const exp = Math.floor(Date.now() / 1000) + 600; // 10 minutes
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${id}:${mode}:${exp}`)
      .digest("hex");

    const signedUrl = `${backendUrl}/api/audio/${encodeURIComponent(id)}?mode=${mode}&exp=${exp}&sig=${sig}`;
    return NextResponse.json({
      id,
      source: "youtube",
      mode,
      url: signedUrl,
    });
  }

  if (source !== "saavn") {
    return NextResponse.json(
      { error: "Invalid source; expected saavn or youtube" },
      { status: 400 }
    );
  }

  const cacheKey = `saavn:${id}:${quality}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json({
      id,
      source: cached.source,
      url: cached.url,
      cached: true,
    });
  }

  try {
    const url = await getSaavnStream(id, quality);
    setCached(cacheKey, url, "saavn");
    return NextResponse.json({ id, source: "saavn", url, cached: false });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Stream extraction failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
