import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSaavnStream } from "@/lib/music-providers";
import {
  isRapidApiConfigured,
  resolveViaRapidApi,
} from "@/lib/yt-downloader-api";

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

function signRenderRelayUrl(
  backendUrl: string,
  secret: string,
  targetUrl: string,
  headers?: Record<string, string>
): string {
  const exp = Math.floor(Date.now() / 1000) + 600; // 10 minutes
  const b64headers =
    headers && Object.keys(headers).length > 0
      ? Buffer.from(JSON.stringify(headers), "utf8").toString("base64url")
      : "";
  const msg = b64headers
    ? `relay:${targetUrl}:${exp}:${b64headers}`
    : `relay:${targetUrl}:${exp}`;
  const sig = crypto.createHmac("sha256", secret).update(msg).digest("hex");

  const relay = new URL(`${backendUrl}/api/relay`);
  relay.searchParams.set("url", targetUrl);
  relay.searchParams.set("exp", String(exp));
  relay.searchParams.set("sig", sig);
  if (b64headers) {
    relay.searchParams.set("b64headers", b64headers);
  }
  return relay.toString();
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  const source = searchParams.get("source") ?? "saavn";
  const quality =
    searchParams.get("quality") === "320kbps" ? "320kbps" : "160kbps";
  const mode = searchParams.get("mode") === "download" ? "download" : "stream";
  const provider = searchParams.get("provider")?.trim() ?? "";

  if (!id) {
    return NextResponse.json({ error: "Missing 'id'" }, { status: 400 });
  }

  if (source === "youtube") {
    const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
    const secret = process.env.PULSE_API_SECRET?.trim() ?? "";
    const rapidConfigured = isRapidApiConfigured();
    let rapidWarning: string | undefined;

    if (
      provider !== "render" &&
      (mode === "download" || provider === "rapidapi") &&
      rapidConfigured
    ) {
      try {
        const resolved = await resolveViaRapidApi(id);
        if (resolved?.url) {
          const finalUrl =
            backendUrl && secret
              ? signRenderRelayUrl(
                  backendUrl,
                  secret,
                  resolved.url,
                  resolved.headers
                )
              : resolved.url;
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
      source: "youtube",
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
