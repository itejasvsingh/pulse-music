import { NextResponse } from "next/server";

export async function GET() {
  const youtubeEnabled = Boolean(process.env.YTDLP_BACKEND_URL?.trim());
  return NextResponse.json({ youtubeEnabled });
}
