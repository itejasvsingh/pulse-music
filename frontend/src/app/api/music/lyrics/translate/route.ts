import { NextRequest, NextResponse } from "next/server";

const TRANSLATE_URL =
  "https://translate.googleapis.com/translate_a/single";

async function translateChunk(
  lines: string[],
  targetLang: string
): Promise<string[]> {
  const joined = lines.join("\n");
  const params = new URLSearchParams({
    client: "gtx",
    sl: "auto",
    tl: targetLang,
    dt: "t",
    q: joined,
  });

  const res = await fetch(`${TRANSLATE_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Translation failed (${res.status})`);
  }
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    return lines;
  }

  const translatedText = (data[0] as unknown[])
    .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
    .join("");

  const split = translatedText.split(/\r?\n/);
  if (split.length === lines.length) {
    return split.map((line, i) => line.trim() || lines[i]);
  }
  // Fallback line-by-line normalization if provider merged/split newlines
  return lines.map((orig, i) => split[i]?.trim() || orig);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      lines?: unknown;
      targetLang?: unknown;
    };
    const rawLines = Array.isArray(body.lines)
      ? body.lines.slice(0, 140).map((l) => String(l ?? "").trim())
      : [];
    const targetLang =
      typeof body.targetLang === "string" && /^[a-z]{2}(-[A-Z]{2})?$/.test(body.targetLang)
        ? body.targetLang
        : "en";

    if (rawLines.length === 0) {
      return NextResponse.json({ translatedLines: [] });
    }

    const translatedLines: string[] = [];
    const CHUNK_SIZE = 30;
    for (let i = 0; i < rawLines.length; i += CHUNK_SIZE) {
      const chunk = rawLines.slice(i, i + CHUNK_SIZE);
      const out = await translateChunk(chunk, targetLang);
      translatedLines.push(...out);
    }

    return NextResponse.json({ translatedLines, targetLang });
  } catch {
    return NextResponse.json(
      { error: "Unable to translate lyrics right now" },
      { status: 502 }
    );
  }
}
