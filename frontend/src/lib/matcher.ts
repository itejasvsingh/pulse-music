export function normalizeTrackText(str: string): string {
  return str
    .toLowerCase()
    .replace(
      /\([^)]*(official|video|audio|lyric|lyrics|hd|4k|visualizer|remastered)[^)]*\)/gi,
      ""
    )
    .replace(
      /\[[^\]]*(official|video|audio|lyric|lyrics|hd|4k|visualizer|remastered)[^\]]*\]/gi,
      ""
    )
    .replace(/\b(ft\.?|feat\.?|featuring)\b/gi, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isStrictTrackMatch(
  candidate: { title: string; artist: string; duration: number },
  targetTitle: string,
  targetArtist: string,
  targetDurationSeconds: number
): boolean {
  const normTitle = normalizeTrackText(targetTitle);
  const normArtist = normalizeTrackText(targetArtist);
  if (!normTitle) return false;

  const cTitle = normalizeTrackText(candidate.title);
  const cArtist = normalizeTrackText(candidate.artist);

  const titleMatch =
    cTitle === normTitle ||
    cTitle.includes(normTitle) ||
    normTitle.includes(cTitle);
  if (!titleMatch) return false;

  if (normArtist && normArtist !== "youtube" && normArtist !== "unknown") {
    const artistTokens = normArtist.split(" ").filter((w) => w.length > 1);
    const artistMatch =
      cArtist.includes(normArtist) ||
      normArtist.includes(cArtist) ||
      artistTokens.some((tok) => cArtist.includes(tok));
    if (!artistMatch) return false;
  }

  if (targetDurationSeconds > 0 && candidate.duration > 0) {
    if (Math.abs(candidate.duration - targetDurationSeconds) > 5) return false;
  }

  return true;
}

export function isExactTrackMatch(
  a: { title: string; artist: string; duration: number },
  b: { title: string; artist: string; duration: number }
): boolean {
  const titleA = normalizeTrackText(a.title);
  const titleB = normalizeTrackText(b.title);
  if (!titleA || titleA !== titleB) return false;

  const tokensA = normalizeTrackText(a.artist).split(" ").filter(Boolean);
  const tokensB = new Set(normalizeTrackText(b.artist).split(" ").filter(Boolean));
  if (tokensA.length === 0 || tokensB.size === 0) return false;
  if (!tokensA.some((tok) => tokensB.has(tok))) return false;

  if (a.duration > 0 && b.duration > 0) {
    if (Math.abs(a.duration - b.duration) > 5) return false;
  }

  return true;
}
