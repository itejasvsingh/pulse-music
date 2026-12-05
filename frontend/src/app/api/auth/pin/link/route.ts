import { NextRequest } from "next/server";
import { proxyPinAuthRequest } from "@/lib/pin-auth-proxy";

export async function POST(request: NextRequest) {
  return proxyPinAuthRequest(request, "/api/auth/pin/link", true);
}
