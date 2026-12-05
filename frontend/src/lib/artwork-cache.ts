export interface FetchedArtwork {
  blob: Blob;
  mimeType: string;
}

const artworkUrlCache = new Map<string, string>();
const artworkDataUrlCache = new Map<string, string>();

const MIN_HD_THUMB_BYTES = 1500;

export function getHdArtworkCandidates(
  imageUrl: string,
  track?: { id: string; source?: string }
): string[] {
  const candidates: string[] = [];
  const pushUnique = (url: string) => {
    const trimmed = url.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  const trimmed = imageUrl?.trim() ?? "";

  if (
    trimmed.includes("googleusercontent.com") ||
    trimmed.includes("ggpht.com")
  ) {
    const upgraded = trimmed
      .replace(/=w\d+-h\d+[^?\s]*/i, "=w1080-h1080-l90-rj")
      .replace(/=s\d+[^?\s]*/i, "=s1080");
    pushUnique(upgraded);
  }

  if (trimmed.includes("saavncdn.com")) {
    const upgraded = trimmed.replace(/-(?:50x50|150x150)\./i, "-500x500.");
    pushUnique(upgraded);
  }

  if (track?.source === "youtube" && track.id) {
    pushUnique(`https://i.ytimg.com/vi/${track.id}/maxresdefault.jpg`);
    pushUnique(`https://i.ytimg.com/vi/${track.id}/sddefault.jpg`);
    pushUnique(`https://i.ytimg.com/vi/${track.id}/hq720.jpg`);
    if (trimmed) pushUnique(trimmed);
    pushUnique(`https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`);
  } else if (trimmed) {
    pushUnique(trimmed);
  }

  return candidates;
}

export function getCachedOfflineArtworkObjectUrl(
  trackId: string
): string | undefined {
  return artworkUrlCache.get(trackId);
}

export function setCachedOfflineArtworkObjectUrl(
  trackId: string,
  blob: Blob,
  createObjectUrl: (b: Blob) => string = (b) => URL.createObjectURL(b)
): string {
  const existing = artworkUrlCache.get(trackId);
  if (existing) return existing;
  const created = createObjectUrl(blob);
  artworkUrlCache.set(trackId, created);
  return created;
}

export function revokeOfflineArtworkUrl(
  trackId: string,
  revokeObjectUrl: (url: string) => void = (u) => URL.revokeObjectURL(u)
): void {
  const existing = artworkUrlCache.get(trackId);
  if (existing) {
    try {
      revokeObjectUrl(existing);
    } catch {
      // Ignore revoke errors
    }
    artworkUrlCache.delete(trackId);
  }
  artworkDataUrlCache.delete(trackId);
}

export async function blobToDataUrl(
  trackId: string,
  blob: Blob
): Promise<string> {
  const cached = artworkDataUrlCache.get(trackId);
  if (cached) return cached;
  if (typeof FileReader === "undefined") return "";
  const dataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(blob);
  });
  if (dataUrl) {
    artworkDataUrlCache.set(trackId, dataUrl);
  }
  return dataUrl;
}

export async function fetchArtworkBlobWithFallback(
  imageUrl: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<FetchedArtwork | null> {
  const trimmed = imageUrl?.trim();
  if (!trimmed) return null;

  const tryFetch = async (url: string): Promise<FetchedArtwork | null> => {
    try {
      const res = await fetchFn(url, { signal });
      if (!res.ok) return null;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct && !ct.startsWith("image/") && ct !== "application/octet-stream") {
        return null;
      }
      const blob = await res.blob();
      if (!blob || blob.size === 0) return null;
      return {
        blob,
        mimeType: blob.type || ct || "image/jpeg",
      };
    } catch {
      return null;
    }
  };

  const direct = await tryFetch(trimmed);
  if (direct) return direct;

  if (trimmed.startsWith("https://")) {
    return tryFetch(`/api/music/image-proxy?url=${encodeURIComponent(trimmed)}`);
  }
  return null;
}

export async function fetchHdArtworkBlobWithFallback(
  imageUrl: string,
  track?: { id: string; source?: string },
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<FetchedArtwork | null> {
  const candidates = getHdArtworkCandidates(imageUrl, track);
  for (const candidate of candidates) {
    if (signal?.aborted) return null;
    const fetched = await fetchArtworkBlobWithFallback(candidate, signal, fetchFn);
    if (!fetched) continue;
    if (
      (candidate.endsWith("/maxresdefault.jpg") ||
        candidate.endsWith("/sddefault.jpg") ||
        candidate.endsWith("/hq720.jpg")) &&
      fetched.blob.size < MIN_HD_THUMB_BYTES
    ) {
      continue;
    }
    return fetched;
  }
  return null;
}
