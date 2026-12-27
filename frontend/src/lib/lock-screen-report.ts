import { isAppleMobile, isInstalled } from "./platform";

/**
 * What an iPhone did with Pulse while it was locked, for finding out why its lock screen buttons
 * don't work. Kept on the phone, without song names; only the user can copy it.
 */
const KEY = "pulse_lock_screen_report";
const MAX_LINES = 160;
const BEAT_MS = 5000;

let lines: string[] | null = null;

export function note(text: string): void {
  if (!isAppleMobile()) return;
  try {
    lines ??= JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
    lines.push(`${new Date().toTimeString().slice(0, 8)} ${text}`);
    lines = lines.slice(-MAX_LINES);
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    // Only a report: never in the way of the music
  }
}

const describe = (audio: HTMLAudioElement | null) =>
  audio
    ? `${audio.paused ? "paused" : "playing"} ${audio.currentTime.toFixed(0)}s ready${audio.readyState} ${audio.src.split(":")[0] || "empty"} screen=${navigator.mediaSession?.playbackState}`
    : "no player";

/** A lock screen button reached Pulse. Also notes what came of it. */
export function noteButton(name: string, getAudio: () => HTMLAudioElement | null): void {
  note(`BUTTON ${name}: was ${describe(getAudio())}`);
  setTimeout(() => note(`  after ${name}: ${describe(getAudio())}`), 1200);
}

export function startReport(getAudio: () => HTMLAudioElement | null): () => void {
  if (!isAppleMobile()) return () => {};
  note(`--- opened, version ${process.env.NEXT_PUBLIC_VERSION}, ${isInstalled() ? "home screen" : "browser"}`);
  const onMedia = (event: Event) => {
    const audio = getAudio();
    if (event.target === audio) note(`${event.type}${event.type === "error" ? ` ${audio?.error?.code}` : ""}: ${describe(audio)}`);
  };
  const onVisibility = () => note(`${document.visibilityState}: ${describe(getAudio())}`);
  let last = Date.now();
  const beat = setInterval(() => {
    const late = Date.now() - last - BEAT_MS;
    if (late > 10_000) note(`was frozen for ${Math.round(late / 1000)}s`);
    last = Date.now();
  }, BEAT_MS);
  const events = ["play", "playing", "pause", "error", "stalled"];
  for (const name of events) document.addEventListener(name, onMedia, true);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    clearInterval(beat);
    for (const name of events) document.removeEventListener(name, onMedia, true);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

export function lockScreenReport(): string {
  const session = (navigator as { audioSession?: { type?: string; state?: string } }).audioSession;
  return [
    "Pulse lock screen report",
    `version ${process.env.NEXT_PUBLIC_VERSION}, ${isInstalled() ? "home screen" : "browser"}`,
    navigator.userAgent,
    `sound: ${session?.type ?? "unknown"} ${session?.state ?? ""}`,
    ...(lines ?? (JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[])),
  ].join("\n");
}
