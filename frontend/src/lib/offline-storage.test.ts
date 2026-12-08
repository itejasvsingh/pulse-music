import assert from "node:assert/strict";
import test from "node:test";
import { computePlaylistOfflineBreakdown } from "./offline-storage.ts";

test("computePlaylistOfflineBreakdown aggregates unique downloaded track bytes per playlist and sorts descending", () => {
  const bytesMap = new Map<string, number>([
    ["t1", 3_000_000],
    ["t2", 5_000_000],
    ["t3", 2_000_000],
  ]);

  const result = computePlaylistOfflineBreakdown(
    [
      { id: 1, name: "Chill", trackIds: ["t1", "t1", "missing"] },
      { id: 2, name: "Workout", trackIds: ["t2", "t3"] },
      { id: 3, name: "Empty", trackIds: ["missing"] },
    ],
    bytesMap
  );

  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    playlistId: "2",
    name: "Workout",
    trackCount: 2,
    bytes: 7_000_000,
    trackIds: ["t2", "t3"],
  });
  assert.deepEqual(result[1], {
    playlistId: "1",
    name: "Chill",
    trackCount: 1,
    bytes: 3_000_000,
    trackIds: ["t1"],
  });
});
