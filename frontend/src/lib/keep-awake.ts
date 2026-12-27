import { note } from "./lock-screen-report";
import { isAppleMobile } from "./platform";

/**
 * iPhones freeze a web app about ten seconds after its sound stops. The lock screen still shows the
 * player, but its buttons no longer reach the app. Sound too quiet to hear, made here instead of by
 * a player so the lock screen rightly says "paused", keeps the app going.
 *
 * iOS must not take this sound for the song, or the lock screen's buttons would go to it:
 * - It is off while a song plays.
 * - It is made in a frame of its own that may not use the microphone. The page tells iOS that it plays
 *   music (audioSession.type), which makes its sounds get the buttons, but not those of such a frame.
 * - iOS lets the bar be dragged only when the sound that started last can jump, and this one can't.
 *   So an empty track, which can, starts right after it. Being muted, it never gets the buttons.
 */
let context: AudioContext | null = null;
let emptyTrack: HTMLAudioElement | null = null;
let songPaused = false;

// Lasts 64 minutes at this speed, longer than Pulse stays awake: repeating it moves the song's bar
const EMPTY_SECONDS = 240;
const EMPTY_SPEED = 1 / 16;
const EMPTY_RATE = 8000;

/** Silence as a WAV file. */
function emptySound(): Blob {
  const size = EMPTY_SECONDS * EMPTY_RATE;
  const header = new DataView(new ArrayBuffer(44));
  const text = (at: number, value: string) =>
    [...value].forEach((letter, i) => header.setUint8(at + i, letter.charCodeAt(0)));
  text(0, "RIFF");
  header.setUint32(4, 36 + size, true);
  text(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // plain samples
  header.setUint16(22, 1, true); // one channel
  header.setUint32(24, EMPTY_RATE, true);
  header.setUint32(28, EMPTY_RATE, true);
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true); // bits per sample
  text(36, "data");
  header.setUint32(40, size, true);
  return new Blob([header, new Uint8Array(size).fill(128)], { type: "audio/wav" });
}

/** iOS takes the empty track's start and stop for the song's, so say again what the song does. */
function songIs(state: MediaSessionPlaybackState): void {
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = state;
}

async function startEmptyTrack(): Promise<void> {
  if (!emptyTrack) {
    emptyTrack = new Audio(URL.createObjectURL(emptySound()));
    emptyTrack.muted = true;
  }
  emptyTrack.currentTime = 0;
  emptyTrack.defaultPlaybackRate = EMPTY_SPEED;
  emptyTrack.playbackRate = EMPTY_SPEED;
  await emptyTrack.play();
  if (songPaused) {
    songIs("paused");
    note("empty track: running");
  } else {
    stopEmptyTrack();
  }
}

function stopEmptyTrack(): void {
  if (!emptyTrack || emptyTrack.paused) return;
  const state = navigator.mediaSession?.playbackState;
  emptyTrack.addEventListener("pause", () => songIs(songPaused ? "paused" : state), { once: true });
  emptyTrack.pause();
  songIs(state);
}

function createContext(): AudioContext {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.allow = "microphone 'none'";
  frame.title = "";
  document.body.append(frame);
  const FrameAudioContext = (frame.contentWindow as (Window & typeof globalThis) | null)?.AudioContext;
  const created = new (FrameAudioContext ?? AudioContext)();
  const source = created.createConstantSource();
  const volume = created.createGain();
  volume.gain.value = 0.00001;
  source.connect(volume).connect(created.destination);
  source.start();
  created.onstatechange = () => note(`awake sound: ${created.state}`);
  return created;
}

/** The song just paused. */
export function stayAwake(): void {
  songPaused = true;
  startAwakeSound()?.then(() => (songPaused ? startEmptyTrack() : undefined)).catch(noteRefusal);
}

/** Call this from the tap that starts a song: iPhones only allow sound to begin there. */
export function allowStayingAwake(): void {
  startAwakeSound()?.catch(noteRefusal);
}

const noteRefusal = (error: unknown) => note(`awake sound refused: ${error}`);

function startAwakeSound(): Promise<void> | undefined {
  if (!isAppleMobile()) return undefined;
  try {
    context ??= createContext();
    // Whatever its state is now: it may just be on its way to sleep
    return context.resume();
  } catch (error) {
    console.warn("Staying awake while paused isn't possible", error);
    return undefined;
  }
}

export function letSleep(): void {
  songPaused = false;
  stopEmptyTrack();
  context?.suspend().catch((error: unknown) => note(`awake sound won't stop: ${error}`));
}
