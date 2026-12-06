export type EqPresetId =
  | "flat"
  | "bass_boost"
  | "vocal"
  | "treble"
  | "late_night";

export interface EqPresetConfig {
  id: EqPresetId;
  label: string;
  lowGainDb: number;
  midGainDb: number;
  highGainDb: number;
}

export const EQ_PRESETS: EqPresetConfig[] = [
  { id: "flat", label: "Flat", lowGainDb: 0, midGainDb: 0, highGainDb: 0 },
  {
    id: "bass_boost",
    label: "Bass Boost",
    lowGainDb: 5.5,
    midGainDb: -1,
    highGainDb: 1.5,
  },
  { id: "vocal", label: "Vocal", lowGainDb: -2, midGainDb: 4.5, highGainDb: 2 },
  {
    id: "treble",
    label: "Treble",
    lowGainDb: -1,
    midGainDb: 1,
    highGainDb: 5.5,
  },
  {
    id: "late_night",
    label: "Late Night",
    lowGainDb: 2.5,
    midGainDb: 2,
    highGainDb: -2.5,
  },
];

export function getEqPresetConfig(id: EqPresetId): EqPresetConfig {
  return EQ_PRESETS.find((p) => p.id === id) ?? EQ_PRESETS[0];
}

/**
 * Equal-power crossfade gains for progress in [0, 1].
 * Keeps perceived loudness steady across the transition.
 */
export function computeCrossfadeGains(progress: number): {
  outgoing: number;
  incoming: number;
} {
  const t = Math.min(1, Math.max(0, progress));
  return {
    outgoing: Math.cos(t * Math.PI * 0.5),
    incoming: Math.sin(t * Math.PI * 0.5),
  };
}

export interface LocalAudioEqGraph {
  applyPreset: (preset: EqPresetId) => void;
  resume: () => Promise<void>;
  dispose: () => void;
}

/**
 * Connects a dedicated local-only <audio> element (used solely for IndexedDB
 * blob: URLs) through a 3-band Web Audio BiquadFilter chain.
 * Never call this on the remote streaming <audio> decks to avoid CORS muting.
 */
export function createLocalAudioEqGraph(
  audioEl: HTMLAudioElement
): LocalAudioEqGraph | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audioEl);

    const low = ctx.createBiquadFilter();
    low.type = "lowshelf";
    low.frequency.value = 120;

    const mid = ctx.createBiquadFilter();
    mid.type = "peaking";
    mid.frequency.value = 1000;
    mid.Q.value = 0.9;

    const high = ctx.createBiquadFilter();
    high.type = "highshelf";
    high.frequency.value = 8000;

    source.connect(low);
    low.connect(mid);
    mid.connect(high);
    high.connect(ctx.destination);

    return {
      applyPreset(preset: EqPresetId) {
        const cfg = getEqPresetConfig(preset);
        low.gain.setTargetAtTime(cfg.lowGainDb, ctx.currentTime, 0.04);
        mid.gain.setTargetAtTime(cfg.midGainDb, ctx.currentTime, 0.04);
        high.gain.setTargetAtTime(cfg.highGainDb, ctx.currentTime, 0.04);
      },
      async resume() {
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }
      },
      dispose() {
        try {
          source.disconnect();
          low.disconnect();
          mid.disconnect();
          high.disconnect();
          void ctx.close().catch(() => {});
        } catch {
          // Ignore teardown errors
        }
      },
    };
  } catch {
    return null;
  }
}
