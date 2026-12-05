import assert from "node:assert/strict";
import test from "node:test";
import { selectStreamCacheEvictions } from "./stream-cache.ts";

test("selectStreamCacheEvictions keeps newest entries within maxTracks and maxBytes", () => {
  const records = [
    { trackId: "t1", lastPlayedAt: 100, sizeBytes: 10_000_000 },
    { trackId: "t2", lastPlayedAt: 200, sizeBytes: 10_000_000 },
    { trackId: "t3", lastPlayedAt: 300, sizeBytes: 10_000_000 },
    { trackId: "t4", lastPlayedAt: 400, sizeBytes: 10_000_000 },
  ];

  // Count cap: max 2 tracks -> evict t1, t2
  assert.deepEqual(selectStreamCacheEvictions(records, 2, 100_000_000), ["t1", "t2"]);

  // Byte cap: max 25 MB -> evict t1, t2 (leaving 20 MB)
  assert.deepEqual(selectStreamCacheEvictions(records, 12, 25_000_000), ["t1", "t2"]);
});

test("selectStreamCacheEvictions returns empty array when within both limits", () => {
  const records = [
    { trackId: "t1", lastPlayedAt: 100, sizeBytes: 5_000_000 },
    { trackId: "t2", lastPlayedAt: 200, sizeBytes: 5_000_000 },
  ];
  assert.deepEqual(selectStreamCacheEvictions(records, 12, 120 * 1024 * 1024), []);
});
