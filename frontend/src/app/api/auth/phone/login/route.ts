import { NextRequest, NextResponse } from "next/server";
import { loginPinAccountServer } from "@/lib/pin-auth-server";

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }
  const phoneNumber = typeof body.phoneNumber === "string" ? body.phoneNumber : "";
  const res = await loginPinAccountServer({
    identifier: phoneNumber,
    pin: typeof body.pin === "string" ? body.pin : null,
  });
  return NextResponse.json(res.body, { status: res.status });
}
