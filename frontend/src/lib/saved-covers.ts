/** Which downloaded song holds each cover, so a cover can be found by its web address alone. */
let songByCover = new Map<string, string>();
const listeners = new Set<() => void>();

/** The same picture comes in several sizes. */
export function coverKey(url: string): string {
  const video = /\/vi(?:_webp)?\/([\w-]{11})\//.exec(url);
  if (video) return `yt:${video[1]}`;
  return url
    .replace(/^https?:/, "")
    .replace(/-\d+x\d+(\.\w+)/, "$1")
    .replace(/=(?:w\d+-h\d+|s\d+)[^/?]*$/, "");
}

export function setSavedCovers(songs: { id: string; source: string; image: string }[]): void {
  const next = new Map<string, string>();
  for (const song of songs) {
    if (song.image) next.set(coverKey(song.image), song.id);
    if (song.source === "youtube") next.set(`yt:${song.id}`, song.id);
  }
  songByCover = next;
  listeners.forEach((listener) => listener());
}

/** The downloaded song that has this cover, if any. */
export const songWithCover = (url: string): string => (url && songByCover.get(coverKey(url))) || "";

export function subscribeToSavedCovers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
