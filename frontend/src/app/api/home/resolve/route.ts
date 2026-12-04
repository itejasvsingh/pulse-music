import { NextRequest, NextResponse } from "next/server";
import {
  findStrictSaavnTrack,
  findStrictYouTubeTrack,
} from "@/lib/music-providers";
import type { DeezerTrack } from "@/lib/types";

export async function POST(request: NextRequest) {
  let body: DeezerTrack;
  try {
    body = (await request.json()) as DeezerTrack;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body?.title) {
    return NextResponse.json({ error: "Missing title" }, { status: 400 });
  }

  // (a) Strict Saavn match
  try {
    const saavnTrack = await findStrictSaavnTrack(
      body.title,
      body.artist || "",
      Number(body.duration) || 0
    );
    if (saavnTrack) {
      return NextResponse.json({ track: saavnTrack, unavailable: false });
    }
  } catch {
    // Continue to YouTube fallback
  }

  // (b) Strict YouTube match via backend (only if YTDLP_BACKEND_URL is configured)
  if (process.env.YTDLP_BACKEND_URL?.trim()) {
    try {
      const ytTrack = await findStrictYouTubeTrack(
        body.title,
        body.artist || "",
        Number(body.duration) || 0
      );
      if (ytTrack) {
        return NextResponse.json({ track: ytTrack, unavailable: false });
      }
    } catch {
      // Fall through to unavailable
    }
  }

  // (c) Not available
  return NextResponse.json({ track: null, unavailable: true });
}
