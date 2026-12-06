import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateTrackHarmonicProfile,
  smartReorderTracks,
} from "./smart-reorder.ts";
import type { Track } from "./types.ts";

function makeTrack(
  id: string,
  title: string,
  extra: Partial<Track> = {}
): Track {
  return {
    id,
    source: "saavn",
    title,
    artist: "Artist",
    album: "Album",
    image: "",
    duration: 210,
    ...extra,
  };
}

test("smartReorderTracks preserves all tracks without duplicates or drops", () => {
  const tracks: Track[] = [
    makeTrack("t1", "High Energy Gym Remix", { bpm: 132, musicalKey: "Am" }),
    makeTrack("t2", "Rainy Night Lo-Fi", { bpm: 78, musicalKey: "Cm" }),
    makeTrack("t3", "Sunset Acoustic", { bpm: 82, musicalKey: "Eb" }),
    makeTrack("t4", "Midnight Club Dance", { bpm: 128, musicalKey: "C" }),
    makeTrack("t5", "Morning Walk", { bpm: 100, musicalKey: "G" }),
  ];

  const reordered = smartReorderTracks(tracks);
  assert.equal(reordered.length, tracks.length);
  assert.deepEqual(
    reordered.map((t) => t.id).sort(),
    tracks.map((t) => t.id).sort()
  );
});

test("smartReorderTracks groups close BPM & compatible Camelot keys together", () => {
  const tracks: Track[] = [
    makeTrack("fast-1", "Fast A", { bpm: 130, musicalKey: "Am" }),
    makeTrack("slow-1", "Slow A", { bpm: 75, musicalKey: "Dm" }),
    makeTrack("fast-2", "Fast B", { bpm: 132, musicalKey: "C" }),
    makeTrack("slow-2", "Slow B", { bpm: 78, musicalKey: "F" }),
  ];

  const reordered = smartReorderTracks(tracks);
  // Starts at slow-1 (75 BPM), should transition to slow-2 (78 BPM, compatible key 7B vs 7A)
  assert.equal(reordered[0].id, "slow-1");
  assert.equal(reordered[1].id, "slow-2");
});

test("estimateTrackHarmonicProfile parses explicit BPM hints from title", () => {
  const track = makeTrack("t-bpm", "Warmup Groove 124 BPM");
  const profile = estimateTrackHarmonicProfile(track);
  assert.equal(profile.bpm, 124);
});
