import { NextRequest, NextResponse } from "next/server";
import { searchSaavn, searchYouTube } from "@/lib/music-providers";
import type { Track } from "@/lib/types";

interface AiPlaylistPlan {
  title: string;
  queries: string[];
}

function buildFallbackQueries(prompt: string): AiPlaylistPlan {
  const clean = prompt.trim();
  const lower = clean.toLowerCase();
  const qualifiers: string[] = [];

  if (/90s|1990/.test(lower)) qualifiers.push("90s classic");
  if (/2000s|00s/.test(lower)) qualifiers.push("2000s hits");
  if (/80s|retro/.test(lower)) qualifiers.push("80s retro");
  if (/rain|monsoon|chill|night|lofi|lo-fi/.test(lower)) {
    qualifiers.push("chill acoustic", "late night lofi");
  }
  if (/gym|workout|run|pump|energy/.test(lower)) {
    qualifiers.push("high energy workout", "upbeat remix");
  }
  if (/bollywood|hindi/.test(lower)) {
    qualifiers.push("bollywood hits", "hindi indie");
  }
  if (/drive|road|highway/.test(lower)) {
    qualifiers.push("road trip hits", "cruising playlist");
  }

  const queries = Array.from(
    new Set([
      clean,
      ...qualifiers.map((q) => `${clean} ${q}`),
      `${clean} top songs`,
      `${clean} essentials`,
    ])
  ).slice(0, 6);

  const title =
    clean.length > 38 ? `${clean.slice(0, 35).trim()}...` : clean;
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    queries,
  };
}

async function generatePlanWithGroq(
  prompt: string
): Promise<AiPlaylistPlan | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

  try {
    const res = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.7,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'Return strict JSON with shape {"title": string, "queries": string[]} where queries is 8-10 specific "Song Title - Artist" search queries matching the mood, era, and genre. Return only valid JSON.',
            },
            {
              role: "user",
              content: `Create a music playlist plan for: "${prompt}"`,
            },
          ],
        }),
        signal: AbortSignal.timeout(7000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content;
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as {
      title?: unknown;
      queries?: unknown;
    };
    if (
      typeof parsed.title === "string" &&
      Array.isArray(parsed.queries) &&
      parsed.queries.length > 0
    ) {
      return {
        title: parsed.title.trim().slice(0, 80) || prompt.slice(0, 40),
        queries: parsed.queries
          .map((q) => String(q ?? "").trim())
          .filter(Boolean)
          .slice(0, 10),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { prompt?: unknown };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return NextResponse.json(
        { error: "Please enter a mood, era, or vibe prompt" },
        { status: 400 }
      );
    }

    const plan =
      (await generatePlanWithGroq(prompt)) ?? buildFallbackQueries(prompt);

    const seen = new Set<string>();
    const tracks: Track[] = [];

    const batches = await Promise.allSettled(
      plan.queries.map(async (q) => {
        const [sv, yt] = await Promise.allSettled([
          searchSaavn(q, 3),
          searchYouTube(q, "music_songs"),
        ]);
        const list: Track[] = [];
        if (sv.status === "fulfilled") list.push(...sv.value.slice(0, 2));
        if (yt.status === "fulfilled") list.push(...yt.value.slice(0, 1));
        return list;
      })
    );

    for (const res of batches) {
      if (res.status !== "fulfilled") continue;
      for (const track of res.value) {
        if (!track?.id || seen.has(track.id)) continue;
        seen.add(track.id);
        tracks.push(track);
        if (tracks.length >= 16) break;
      }
      if (tracks.length >= 16) break;
    }

    return NextResponse.json({
      title: plan.title,
      tracks,
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to build AI playlist" },
      { status: 500 }
    );
  }
}
