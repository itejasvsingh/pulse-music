export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (mb >= 1024) {
    return `${mb.toFixed(1)} MB (${(mb / 1024).toFixed(2)} GB)`;
  }
  return `${mb.toFixed(1)} MB`;
}

/** Song title without the film it is from, which Saavn adds: Tu Mil Jaaye (From "KING"). */
export function songTitle(title: string): string {
  return title.replace(/\s*[([]\s*from\s+["“'‘][^)\]]*[)\]]\s*$/i, "") || title;
}
