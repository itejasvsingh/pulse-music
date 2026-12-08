import { NextRequest, NextResponse } from "next/server";
import {
  isAllowedRelayTarget,
  RELAY_CORS_HEADERS,
} from "@/lib/relay-allowlist";

function getAudioContentType(upstream: Response, target: URL): string {
  const contentType = upstream.headers.get("content-type");
  if (contentType?.split(";")[0].trim().toLowerCase().startsWith("audio/")) {
    return contentType;
  }
  if (/\.mp3$/i.test(target.pathname)) return "audio/mpeg";
  return "audio/mp4";
}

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
  if (parsed.hostname.toLowerCase().endsWith("saavncdn.com")) {
    upstreamHeaders["Referer"] = "https://www.jiosaavn.com/";
  }
  const secret = process.env.PULSE_API_SECRET || "";
  if (backendUrl && secret) {
    try {
      if (
        parsed.origin === new URL(backendUrl).origin &&
        parsed.pathname.startsWith("/api/audio/")
      ) {
        upstreamHeaders["X-Pulse-Secret"] = secret;
      }
    } catch {
      // Ignore invalid backend URL
    }
  }
  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    upstreamHeaders["Range"] = rangeHeader;
  }

  const controller = new AbortController();
  const headerTimeout = setTimeout(
    () => controller.abort(new Error("Upstream headers timed out")),
    25_000
  );
  const onRequestAbort = () => controller.abort(request.signal.reason);
  if (request.signal.aborted) {
    onRequestAbort();
  } else {
    request.signal.addEventListener("abort", onRequestAbort, { once: true });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: upstreamHeaders,
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(headerTimeout);

    const responseHeaders = new Headers(RELAY_CORS_HEADERS);
    const passthroughHeaders = [
      "content-length",
      "content-range",
      "cache-control",
    ];
    for (const key of passthroughHeaders) {
      const value = upstream.headers.get(key);
      if (value) responseHeaders.set(key, value);
    }
    responseHeaders.set("Accept-Ranges", "bytes");
    responseHeaders.set("Content-Type", getAudioContentType(upstream, parsed));

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (err) {
    clearTimeout(headerTimeout);
    request.signal.removeEventListener("abort", onRequestAbort);
    const message =
      err instanceof Error ? err.message : "Audio relay request failed";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: RELAY_CORS_HEADERS }
    );
  }
}
