import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMixes, interleave, mixSeeds } from "./taste.ts";
import type { ListeningStatsSummary, Track } from "./types.ts";

const song = (id: string, artist = `Artist ${id}`): Track => ({
  id, source: "saavn", title: `Song ${id}`, artist, album: "", image: "", duration: 200,
});
const list = (prefix: string, count: number, artist?: string) =>
  Array.from({ length: count }, (_, i) => song(`${prefix}${i}`, artist));
const stats = (over: Partial<ListeningStatsSummary> = {}): ListeningStatsSummary => ({
  monthKey: "2026-12",
  monthlyTopTracks: [],
  allTimeTopTracks: [],
  monthlyTopArtists: [],
  allTimeTopArtists: [],
  onRepeatTracks: [],
  ...over,
});

test("seeds prefer the most played, one per artist", () => {
  const top = song("top", "Anuv Jain");
  const seeds = mixSeeds(
    stats({ monthlyTopTracks: [{ track: top, playCount: 9, lastPlayedAt: 1 }] }),
    [song("same", "Anuv Jain, Someone"), song("liked", "Pritam")],
    [song("recent", "The Weeknd")]
  );
  assert.deepEqual(seeds.map((s) => s.id), ["top", "liked", "recent"]);
});

test("mixes alternate between seeds", () => {
  assert.deepEqual(
    interleave([list("a", 2), list("b", 3)]).map((t) => t.id),
    ["a0", "b0", "a1", "b1", "b2"]
  );
});

test("new to you leaves out songs already known, and short mixes are dropped", () => {
  const seeds = [song("seed")];
  const similar = [list("x", 8)];
  const mixes = buildMixes(seeds, similar, stats({ onRepeatTracks: list("r", 2) }), new Set(["x0", "x1"]));
  assert.deepEqual(mixes.map((m) => m.id), ["daily", "new", "like-seed"]);
  assert.ok(!mixes[1].tracks.some((t) => t.id === "x0"));
});

test("someone with no history gets no empty mixes", () => {
  assert.deepEqual(buildMixes([], [], stats(), new Set()), []);
});
