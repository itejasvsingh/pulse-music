import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanLyricsQuery,
  findActiveLyricIndex,
  parseLrc,
} from "./lyrics.ts";

test("cleanLyricsQuery strips YouTube noise and Topic suffix", () => {
  const cleaned = cleanLyricsQuery(
    "Blinding Lights (Official Music Video) [HD] | Synthwave",
    "The Weeknd - Topic"
  );
  assert.equal(cleaned.trackName, "Blinding Lights");
  assert.equal(cleaned.artistName, "The Weeknd");
});

test("parseLrc parses sorted LRC timestamps and findActiveLyricIndex tracks time", () => {
  const lrc = [
    "[00:05.50]First line",
    "[00:12.00][00:24.00]Repeated chorus",
    "[00:18.25]Bridge",
  ].join("\n");

  const lines = parseLrc(lrc);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map((l) => l.time), [5.5, 12, 18.25, 24]);
  assert.equal(findActiveLyricIndex(lines, 1.0), -1);
  assert.equal(findActiveLyricIndex(lines, 6.0), 0);
  assert.equal(findActiveLyricIndex(lines, 18.2), 2);
  assert.equal(findActiveLyricIndex(lines, 30.0), 3);
});
