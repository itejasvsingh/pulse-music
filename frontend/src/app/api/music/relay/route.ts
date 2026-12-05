import { NextRequest, NextResponse } from "next/server";
import {
  isAllowedRelayTarget,
  RELAY_CORS_HEADERS,
} from "@/lib/relay-allowlist";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: RELAY_CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url")?.trim() ?? "";

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Missing 'url' parameter" },
      { status: 400, headers: RELAY_CORS_HEADERS }
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return NextResponse.json(
      { error: "Invalid URL" },
      { status: 400, headers: RELAY_CORS_HEADERS }
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json(
      { error: "Unsupported protocol" },
      { status: 400, headers: RELAY_CORS_HEADERS }
    );
  }

  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "");
  if (!isAllowedRelayTarget(parsed, backendUrl)) {
    return NextResponse.json(
      { error: "Host not allowed" },
      { status: 403, headers: RELAY_CORS_HEADERS }
    );
  }

  const upstreamHeaders: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
  };
  const secret = process.env.PULSE_API_SECRET || "";
  if (backendUrl && secret && parsed.toString().startsWith(backendUrl)) {
    upstreamHeaders["X-Pulse-Secret"] = secret;
  }
  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    upstreamHeaders["Range"] = rangeHeader;
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: upstreamHeaders,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });

    const responseHeaders = new Headers(RELAY_CORS_HEADERS);
    const passthroughHeaders = [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "cache-control",
    ];
    for (const key of passthroughHeaders) {
      const value = upstream.headers.get(key);
      if (value) responseHeaders.set(key, value);
    }
    if (!responseHeaders.has("accept-ranges")) {
      responseHeaders.set("Accept-Ranges", "bytes");
    }
    if (!responseHeaders.has("content-type")) {
      responseHeaders.set("Content-Type", "audio/mp4");
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Audio relay request failed";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: RELAY_CORS_HEADERS }
    );
  }
}
