import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const backendUrl = process.env.YTDLP_BACKEND_URL?.trim().replace(/\/+$/, "");
  const secret = process.env.PULSE_API_SECRET?.trim();
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  if (!backendUrl || !secret || !apiKey) {
    return NextResponse.json(
      { error: "Linked-email sign-in is temporarily unavailable." },
      { status: 503 }
    );
  }

  let credentials: { email?: unknown; password?: unknown };
  try {
    credentials = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (
    typeof credentials.email !== "string" ||
    typeof credentials.password !== "string" ||
    !credentials.email.trim() ||
    !credentials.password
  ) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    const response = await fetch(`${backendUrl}/api/auth/linked-email/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Secret": secret,
      },
      body: JSON.stringify({
        email: credentials.email.trim(),
        password: credentials.password,
        apiKey,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || typeof body?.token !== "string") {
      return NextResponse.json(
        {
          error:
            typeof body?.detail === "string"
              ? body.detail
              : response.status === 401
                ? "Invalid email or password."
                : "Linked-email sign-in is temporarily unavailable.",
        },
        { status: response.status === 401 ? 401 : 503 }
      );
    }

    return NextResponse.json({ token: body.token });
  } catch {
    return NextResponse.json(
      { error: "Linked-email sign-in is temporarily unavailable." },
      { status: 503 }
    );
  }
}
