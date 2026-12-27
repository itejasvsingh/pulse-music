import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSaavnStream } from "@/lib/music-providers";
import { findSongForYouTube } from "@/lib/youtube-backup";
import {
  isRapidApiConfigured,
  resolveViaRapidApi,
} from "@/lib/yt-downloader-api";

export const maxDuration = 60;

interface CachedStream {
  url: string;
  directUrl?: string;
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

function setCached(
  key: string,
  url: string,
  source: string,
  directUrl?: string
) {
  const now = Date.now();
  for (const [k, v] of serverStreamCache) {
    if (now >= v.expiresAt) serverStreamCache.delete(k);
  }
  serverStreamCache.set(key, {
    url,
    directUrl,
    source,
    expiresAt: now + STREAM_CACHE_TTL_MS,
  });
}

function buildVercelRelayUrl(targetUrl: string): string {
  return `/api/music/relay?url=${encodeURIComponent(targetUrl)}`;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";
  const mode = searchParams.get("mode") === "download" ? "download" : "stream";
  // Only for downloads: what is streamed is always the best there is
  const small = mode === "download" && searchParams.get("size") === "small";
  const provider = searchParams.get("provider")?.trim() ?? "";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  if (source === "youtube") {
    const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
    const secret = process.env.PULSE_API_SECRET?.trim() ?? "";
    const rapidConfigured = isRapidApiConfigured();
    let rapidWarning: string | undefined;

    if (provider !== "render" && rapidConfigured) {
      try {
        const resolved = await resolveViaRapidApi(id, { mode });
        if (resolved?.url) {
          const finalUrl = buildVercelRelayUrl(resolved.url);
          return NextResponse.json({
            id,
            source: "rapidapi",
            mode,
            url: finalUrl,
            directUrl: resolved.url,
            mimeType: resolved.mimeType,
            rapidApiConfigured: true,
          });
        }
      } catch (err) {
        rapidWarning =
          err instanceof Error ? err.message : "RapidAPI resolution failed";
      }
    }

    try {
      const title = searchParams.get("title")?.trim();
      const known = title
        ? { title, artist: searchParams.get("artist") ?? "", duration: Number(searchParams.get("duration")) || 0 }
        : null;
      const directUrl = await findSongForYouTube(id, known);
      if (directUrl) {
        return NextResponse.json({ id, source: "saavn", mode, url: buildVercelRelayUrl(directUrl), directUrl });
      }
    } catch (error) {
      console.warn(`Looking for ${id} on Saavn failed`, error);
    }

    if (!backendUrl || !secret) {
      return NextResponse.json(
        {
          error: rapidWarning
            ? `${rapidWarning}; and YouTube backend is not configured`
            : !backendUrl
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
      source: "render",
      mode,
      url: signedUrl,
      rapidApiConfigured: rapidConfigured,
      ...(rapidWarning ? { warning: rapidWarning } : {}),
    });
  }

  if (source !== "saavn") {
    return NextResponse.json(
      { error: "Invalid source; expected saavn or youtube" },
      { status: 400 }
    );
  }

  const cacheKey = `saavn:${id}${small ? ":small" : ""}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json({
      id,
      source: cached.source,
      url: cached.url,
      ...(cached.directUrl ? { directUrl: cached.directUrl } : {}),
      cached: true,
    });
  }

  try {
    const directUrl = await getSaavnStream(id, small);
    const url = buildVercelRelayUrl(directUrl);
    setCached(cacheKey, url, "saavn", directUrl);
    return NextResponse.json({
      id,
      source: "saavn",
      url,
      directUrl,
      cached: false,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Stream extraction failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
