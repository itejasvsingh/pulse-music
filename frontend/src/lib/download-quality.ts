/** What Saavn songs are downloaded in: 320 kbps, or 160 for about half the data and space. */
export type DownloadQuality = "high" | "saver";

const KEY = "pulse_download_quality";
const listeners = new Set<() => void>();

export function getDownloadQuality(): DownloadQuality {
  try {
    return localStorage.getItem(KEY) === "saver" ? "saver" : "high";
  } catch {
    return "high";
  }
}

export function setDownloadQuality(quality: DownloadQuality): void {
  localStorage.setItem(KEY, quality);
  listeners.forEach((listener) => listener());
}

export function subscribeToDownloadQuality(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
