export type SearchProviderFilter = "all" | "youtube" | "saavn";

export interface ParsedSearchQuery {
  cleanQuery: string;
  source: SearchProviderFilter;
}

const YOUTUBE_SUFFIX_RE = /\s+(?:youtube|yt)$/i;
const SAAVN_SUFFIX_RE = /\s+(?:saavn|jiosaavn)$/i;

/**
 * Parses an optional trailing provider keyword ("youtube"/"yt" or "saavn"/"jiosaavn")
 * from a search query while preserving queries that consist solely of the keyword.
 */
export function parseSearchQuerySource(rawQuery: string): ParsedSearchQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { cleanQuery: "", source: "all" };
  }

  if (YOUTUBE_SUFFIX_RE.test(trimmed)) {
    const cleanQuery = trimmed.replace(YOUTUBE_SUFFIX_RE, "").trim();
    if (cleanQuery) {
      return { cleanQuery, source: "youtube" };
    }
  }

  if (SAAVN_SUFFIX_RE.test(trimmed)) {
    const cleanQuery = trimmed.replace(SAAVN_SUFFIX_RE, "").trim();
    if (cleanQuery) {
      return { cleanQuery, source: "saavn" };
    }
  }

  return { cleanQuery: trimmed, source: "all" };
}
