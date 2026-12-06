export interface LrcLine {
  time: number;
  text: string;
}

export interface LyricsPayload {
  syncedLyrics: string | null;
  plainLyrics: string | null;
  instrumental?: boolean;
  translatedLyrics?: string | null;
  translationLang?: string;
}

const NOISE_PATTERNS = [
  /\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyrics?|audio|hd|4k|explicit|remastered(?:\s*\d{4})?)[\)\]]/gi,
  /\s*[\(\[](?:feat\.?|ft\.?)\s+[^\)\]]+[\)\]]/gi,
  /\s*\|\s*.*$/g,
];

export function cleanLyricsQuery(
  title: string,
  artist: string
): { trackName: string; artistName: string } {
  let trackName = title.trim();
  for (const pat of NOISE_PATTERNS) {
    trackName = trackName.replace(pat, "");
  }
  trackName = trackName.replace(/\s+/g, " ").trim();

  let artistName = artist
    .replace(/\s*-\s*Topic$/i, "")
    .split(",")[0]
    .trim();
  if (!artistName) artistName = artist.trim();

  return { trackName: trackName || title.trim(), artistName };
}

const LRC_TAG_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(lrc: string): LrcLine[] {
  const lines: LrcLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    LRC_TAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LRC_TAG_RE.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] ?? "0";
      const frac =
        fracStr.length === 3
          ? Number(fracStr) / 1000
          : fracStr.length === 2
          ? Number(fracStr) / 100
          : Number(fracStr) / 10;
      timestamps.push(mins * 60 + secs + frac);
    }
    if (timestamps.length === 0) continue;
    const text = rawLine.replace(LRC_TAG_RE, "").trim();
    if (!text) continue;
    for (const time of timestamps) {
      lines.push({ time, text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

export function findActiveLyricIndex(
  lines: LrcLine[],
  currentTime: number
): number {
  if (lines.length === 0) return -1;
  const target = currentTime + 0.15;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= target) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
