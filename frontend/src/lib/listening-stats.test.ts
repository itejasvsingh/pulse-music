import assert from "node:assert/strict";
import test from "node:test";
import {
  computeListeningStats,
  formatMonthKey,
  shouldLogPlayEvent,
} from "./listening-stats.ts";
import type { PlayHistoryEvent } from "./types.ts";

test("shouldLogPlayEvent enforces strictly >30 seconds and once per playback session", () => {
  assert.equal(shouldLogPlayEvent(0, false), false);
  assert.equal(shouldLogPlayEvent(29.9, false), false);
  assert.equal(shouldLogPlayEvent(30, false), false);
  assert.equal(shouldLogPlayEvent(30.1, false), true);
  assert.equal(shouldLogPlayEvent(45, true), false);
});

test("computeListeningStats aggregates monthly, all-time, on-repeat, and respects exclusions", () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0);
  const currentMonth = formatMonthKey(now);
  const prevMonth = "2026-11";

  const events: PlayHistoryEvent[] = [
    {
      trackId: "t1",
      source: "saavn",
      title: "Midnight",
      artist: "Artist A",
      album: "Album 1",
      image: "img1",
      duration: 200,
      playedAt: now - 1000,
      monthKey: currentMonth,
    },
    {
      trackId: "t1",
      source: "saavn",
      title: "Midnight",
      artist: "Artist A",
      album: "Album 1",
      image: "img1",
      duration: 200,
      playedAt: now - 2000,
      monthKey: currentMonth,
    },
    {
      trackId: "t2",
      source: "youtube",
      title: "Excluded Track",
      artist: "Artist B",
      album: "Sleep",
      image: "img2",
      duration: 300,
      playedAt: now - 3000,
      monthKey: currentMonth,
    },
    {
      trackId: "t3",
      source: "saavn",
      title: "Throwback",
      artist: "Artist A",
      album: "Old",
      image: "img3",
      duration: 180,
      playedAt: now - 40 * 24 * 60 * 60 * 1000,
      monthKey: prevMonth,
    },
  ];

  const stats = computeListeningStats(events, new Set(["t2"]), now);

  assert.equal(stats.monthKey, currentMonth);
  assert.deepEqual(
    stats.monthlyTopTracks.map((s) => [s.track.id, s.playCount]),
    [["t1", 2]]
  );
  assert.deepEqual(
    stats.allTimeTopTracks.map((s) => [s.track.id, s.playCount]),
    [
      ["t1", 2],
      ["t3", 1],
    ]
  );
  assert.deepEqual(
    stats.allTimeTopArtists.map((a) => [a.artist, a.playCount]),
    [["Artist A", 3]]
  );
  assert.deepEqual(
    stats.onRepeatTracks.map((t) => t.id),
    ["t1"]
  );
});
