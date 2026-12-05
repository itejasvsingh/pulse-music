export interface FetchedArtwork {
  blob: Blob;
  mimeType: string;
}

const artworkUrlCache = new Map<string, string>();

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
