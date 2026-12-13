import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    // In production, send to your analytics provider (Vercel Analytics, GA4, etc.)
    // For now, just log in development
    if (process.env.NODE_ENV === "development") {
      console.log("[Web Vitals]", body);
    }
    // Example: await fetch("https://your-analytics-endpoint.com/vitals", { method: "POST", body: JSON.stringify(body) });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
