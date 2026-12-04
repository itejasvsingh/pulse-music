import { NextRequest, NextResponse } from "next/server";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Range",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

const ALLOWED_DOMAIN_SUFFIXES = ["saavncdn.com", "googlevideo.com"];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  if (/^192\.168\./.test(host)) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd|fe80)/i.test(host)) {
    return true;
  }
  return false;
}

function isAllowedTarget(parsed: URL, backendUrl?: string): boolean {
  const host = parsed.hostname.toLowerCase();

  if (backendUrl) {
    try {
      const backendParsed = new URL(backendUrl);
      if (
        parsed.origin === backendParsed.origin &&
        parsed.pathname.startsWith("/api/audio/")
      ) {
        return true;
      }
    } catch {
      // Ignore invalid backend URL
    }
  }

  if (isPrivateOrLoopbackHost(host)) {
    return false;
  }

  return ALLOWED_DOMAIN_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url")?.trim() ?? "";

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Missing 'url' parameter" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return NextResponse.json(
      { error: "Invalid URL" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json(
      { error: "Unsupported protocol" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "");
  if (!isAllowedTarget(parsed, backendUrl)) {
    return NextResponse.json(
      { error: "Host not allowed" },
      { status: 403, headers: CORS_HEADERS }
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
    });

    const responseHeaders = new Headers(CORS_HEADERS);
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
      err instanceof Error ? err.message : "Audio proxy request failed";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: CORS_HEADERS }
    );
  }
}
