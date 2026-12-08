import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password.trim()) {
    return NextResponse.json(
      { error: "Email and password are required" },
      { status: 400 }
    );
  }

  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "");
  const secret = process.env.PULSE_API_SECRET || "";
  const firebaseApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";

  if (!backendUrl || !secret || !firebaseApiKey) {
    return NextResponse.json(
      { error: "Linked-email login is not configured" },
      { status: 503 }
    );
  }

  try {
    const upstream = await fetch(`${backendUrl}/api/auth/linked-login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Secret": secret,
      },
      body: JSON.stringify({ email, password, firebaseApiKey }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });

    const data = await upstream.json().catch(() => ({}));
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { error: "Linked-email login service unavailable" },
      { status: 502 }
    );
  }
}
