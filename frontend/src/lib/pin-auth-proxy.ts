import { NextRequest, NextResponse } from "next/server";

export async function proxyPinAuthRequest(
  request: NextRequest,
  backendPath: string,
  forwardAuthorization = false
): Promise<NextResponse> {
  const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
  const secret = process.env.PULSE_API_SECRET?.trim() ?? "";
  if (!backendUrl || !secret) {
    return NextResponse.json(
      {
        code: "PHONE_AUTH_UNCONFIGURED",
        detail: "PIN/password authentication requires YTDLP_BACKEND_URL and PULSE_API_SECRET.",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-pulse-secret": secret,
  };
  if (forwardAuthorization) {
    const authHeader = request.headers.get("authorization");
    if (authHeader) {
      headers.authorization = authHeader;
    }
  }

  try {
    const res = await fetch(`${backendUrl}${backendPath}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        code: "NETWORK_ERROR",
        detail: err instanceof Error ? err.message : "Backend unreachable",
      },
      { status: 502 }
    );
  }
}
