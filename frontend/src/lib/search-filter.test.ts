import assert from "node:assert/strict";
import test from "node:test";
import { parseSearchQuerySource } from "./search-filter.ts";

test("parseSearchQuerySource detects trailing youtube/yt keyword and strips it", () => {
  assert.deepEqual(parseSearchQuerySource("Tu Jaane Na youtube"), {
    cleanQuery: "Tu Jaane Na",
    source: "youtube",
  });
  assert.deepEqual(parseSearchQuerySource("  Laal Ishq   YT  "), {
    cleanQuery: "Laal Ishq",
    source: "youtube",
  });
});

test("parseSearchQuerySource detects trailing saavn/jiosaavn keyword and strips it", () => {
  assert.deepEqual(parseSearchQuerySource("Tu Jaane Na saavn"), {
    cleanQuery: "Tu Jaane Na",
    source: "saavn",
  });
  assert.deepEqual(parseSearchQuerySource("Ajab Si JioSaavn"), {
    cleanQuery: "Ajab Si",
    source: "saavn",
  });
});

test("parseSearchQuerySource keeps normal queries as source=all and avoids stripping bare keywords", () => {
  assert.deepEqual(parseSearchQuerySource("Tu Jaane Na"), {
    cleanQuery: "Tu Jaane Na",
    source: "all",
  });
  assert.deepEqual(parseSearchQuerySource("youtube"), {
    cleanQuery: "youtube",
    source: "all",
  });
  assert.deepEqual(parseSearchQuerySource("saavn"), {
    cleanQuery: "saavn",
    source: "all",
  });
});
