import { note } from "./lock-screen-report";
import { isAppleMobile } from "./platform";

/**
 * iPhones freeze a web app about ten seconds after its sound stops. The lock screen still shows the
 * player, but its buttons no longer reach the app. Sound too quiet to hear, made here instead of by
 * a player so the lock screen rightly says "paused", keeps the app going.
 */
let context: AudioContext | null = null;

/** Call from a tap that starts a song: iPhones only allow sound to begin there. */
export function stayAwake(): void {
  if (!isAppleMobile()) return;
  try {
    if (!context) {
      context = new AudioContext();
      const source = context.createConstantSource();
      const volume = context.createGain();
      volume.gain.value = 0.00001;
      source.connect(volume).connect(context.destination);
      source.start();
      const started = context;
      started.onstatechange = () => note(`awake sound: ${started.state}`);
    }
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch (error) {
    console.warn("Staying awake while paused isn't possible", error);
  }
}

export function letSleep(): void {
  if (context?.state === "running") void context.suspend().catch(() => {});
}
