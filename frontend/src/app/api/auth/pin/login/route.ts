import { NextRequest, NextResponse } from "next/server";
import { loginPinAccountServer } from "@/lib/pin-auth-server";

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }
  const identifier = typeof body.identifier === "string" ? body.identifier : "";
  if (!identifier.trim()) {
    return NextResponse.json(
      { code: "MISSING_IDENTIFIER", detail: "Enter your email or mobile number." },
      { status: 400 }
    );
  }
  const res = await loginPinAccountServer({
    identifier,
    pin: typeof body.pin === "string" ? body.pin : null,
    password: typeof body.password === "string" ? body.password : null,
    secret: typeof body.secret === "string" ? body.secret : null,
  });
  return NextResponse.json(res.body, { status: res.status });
}
