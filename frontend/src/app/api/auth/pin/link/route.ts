import { NextRequest, NextResponse } from "next/server";
import { linkPinAccountServer } from "@/lib/pin-auth-server";

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!idToken) {
    return NextResponse.json(
      { code: "INVALID_TOKEN", detail: "Missing Firebase ID token." },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }

  const res = await linkPinAccountServer({
    idToken,
    email: typeof body.email === "string" ? body.email : null,
    phoneNumber: typeof body.phoneNumber === "string" ? body.phoneNumber : null,
    pin: typeof body.pin === "string" ? body.pin : null,
    password: typeof body.password === "string" ? body.password : null,
  });
  return NextResponse.json(res.body, { status: res.status });
}
