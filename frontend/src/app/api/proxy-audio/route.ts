import { NextRequest, NextResponse } from "next/server";
import { isAllowedRelayTarget } from "@/lib/relay-allowlist";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url")?.trim() ?? "";

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Missing 'url' parameter" },
      { status: 400 }
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json(
      { error: "Unsupported protocol" },
      { status: 400 }
    );
  }

  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "");
  if (!isAllowedRelayTarget(parsed, backendUrl)) {
    return NextResponse.json({ error: "Host not allowed" }, { status: 403 });
  }

  const upstreamHeaders: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
  };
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

    const responseHeaders = new Headers();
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
    clearTimeout(headerTimeout);
    request.signal.removeEventListener("abort", onRequestAbort);
    const message =
      err instanceof Error ? err.message : "Audio proxy request failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
