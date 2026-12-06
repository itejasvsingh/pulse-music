import type { Track } from "./types";

export interface TrackHarmonicProfile {
  bpm: number;
  /** Camelot wheel position 1..12 */
  camelotNum: number;
  /** 'A' minor or 'B' major */
  camelotMode: "A" | "B";
  label: string;
}

const KEY_TO_CAMELOT: Record<string, { num: number; mode: "A" | "B" }> = {
  "abm": { num: 1, mode: "A" },
  "g#m": { num: 1, mode: "A" },
  "b": { num: 1, mode: "B" },
  "ebm": { num: 2, mode: "A" },
  "d#m": { num: 2, mode: "A" },
  "f#": { num: 2, mode: "B" },
  "gb": { num: 2, mode: "B" },
  "bbm": { num: 3, mode: "A" },
  "a#m": { num: 3, mode: "A" },
  "db": { num: 3, mode: "B" },
  "c#": { num: 3, mode: "B" },
  "fm": { num: 4, mode: "A" },
  "ab": { num: 4, mode: "B" },
  "g#": { num: 4, mode: "B" },
  "cm": { num: 5, mode: "A" },
  "eb": { num: 5, mode: "B" },
  "d#": { num: 5, mode: "B" },
  "gm": { num: 6, mode: "A" },
  "bb": { num: 6, mode: "B" },
  "a#": { num: 6, mode: "B" },
  "dm": { num: 7, mode: "A" },
  "f": { num: 7, mode: "B" },
  "am": { num: 8, mode: "A" },
  "c": { num: 8, mode: "B" },
  "em": { num: 9, mode: "A" },
  "g": { num: 9, mode: "B" },
  "bm": { num: 10, mode: "A" },
  "d": { num: 10, mode: "B" },
  "f#m": { num: 11, mode: "A" },
  "gbm": { num: 11, mode: "A" },
  "a": { num: 11, mode: "B" },
  "c#m": { num: 12, mode: "A" },
  "dbm": { num: 12, mode: "A" },
  "e": { num: 12, mode: "B" },
};

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Estimates BPM & Camelot key from explicit metadata or lightweight
 * title/duration/artist heuristics so Smart Reorder works cleanly even when
 * remote providers omit audio features.
 */
export function estimateTrackHarmonicProfile(
  track: Track
): TrackHarmonicProfile {
  const text = `${track.title} ${track.album}`.toLowerCase();
  const seed = hashString(`${track.id}:${track.artist}:${track.title}`);

  let bpm = track.bpm && track.bpm > 40 ? track.bpm : 0;
  if (!bpm) {
    const bpmMatch = text.match(/\b(\d{2,3})\s*bpm\b/);
    if (bpmMatch) {
      const parsed = Number(bpmMatch[1]);
      if (parsed >= 55 && parsed <= 200) bpm = parsed;
    }
  }
  if (!bpm) {
    if (/(lofi|lo-fi|chill|acoustic|ballad|slowed|reverb|ambient|sleep)/.test(text)) {
      bpm = 74 + (seed % 22);
    } else if (/(remix|club|dance|edm|techno|house|party|gym|workout|phonk)/.test(text)) {
      bpm = 118 + (seed % 24);
    } else if (/(hip hop|rap|trap|drill)/.test(text)) {
      bpm = 88 + (seed % 20);
    } else {
      // Derive a stable tempo in [86..126] from duration & title hash
      const durFactor = track.duration > 0 ? Math.min(20, Math.round(track.duration / 25)) : 8;
      bpm = 86 + ((seed + durFactor) % 41);
    }
  }

  let camelotNum = ((seed >> 4) % 12) + 1;
  let camelotMode: "A" | "B" = (seed & 1) === 0 ? "A" : "B";
  if (track.musicalKey) {
    const normalized = track.musicalKey.trim().toLowerCase().replace(/\s+/g, "");
    const mapped = KEY_TO_CAMELOT[normalized];
    if (mapped) {
      camelotNum = mapped.num;
      camelotMode = mapped.mode;
    }
  }

  return {
    bpm,
    camelotNum,
    camelotMode,
    label: `${bpm} BPM · ${camelotNum}${camelotMode}`,
  };
}

export function harmonicTransitionCost(
  a: TrackHarmonicProfile,
  b: TrackHarmonicProfile
): number {
  const rawStep = Math.abs(a.camelotNum - b.camelotNum);
  const wheelDist = Math.min(rawStep, 12 - rawStep);
  const modePenalty = a.camelotMode === b.camelotMode ? 0 : wheelDist === 0 ? 0.5 : 2;
  const bpmRatioDiff = Math.abs(a.bpm - b.bpm) / Math.max(60, a.bpm);
  return wheelDist * 1.6 + modePenalty + bpmRatioDiff * 18;
}

/**
 * Reorders tracks by BPM & Camelot musical key proximity using greedy
 * nearest-neighbor traversal. Preserves every track instance (no drops, no duplicates).
 */
export function smartReorderTracks(tracks: Track[]): Track[] {
  if (tracks.length <= 2) return [...tracks];

  const items = tracks.map((track, idx) => ({
    track,
    idx,
    profile: estimateTrackHarmonicProfile(track),
  }));

  // Start from the lowest-BPM opener (or first item on tie) to build a smooth arc
  let startIdx = 0;
  for (let i = 1; i < items.length; i++) {
    if (items[i].profile.bpm < items[startIdx].profile.bpm) {
      startIdx = i;
    }
  }

  const remaining = [...items];
  const ordered = [remaining.splice(startIdx, 1)[0]];

  while (remaining.length > 0) {
    const current = ordered[ordered.length - 1];
    let bestPos = 0;
    let bestCost = harmonicTransitionCost(
      current.profile,
      remaining[0].profile
    );
    for (let i = 1; i < remaining.length; i++) {
      const cost = harmonicTransitionCost(
        current.profile,
        remaining[i].profile
      );
      if (cost < bestCost) {
        bestCost = cost;
        bestPos = i;
      }
    }
    ordered.push(remaining.splice(bestPos, 1)[0]);
  }

  return ordered.map((item) => item.track);
}
