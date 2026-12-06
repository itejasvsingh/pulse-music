import assert from "node:assert/strict";
import test from "node:test";
import {
  extractPrimaryArtist,
  parseTrendingTab,
  rankAndDeduplicateTracks,
  resolveEntriesInBatches,
  type ChartEntry,
} from "./trending-charts.ts";
import type { Track } from "./types.ts";

function makeTrack(id: string, title: string, artist: string): Track {
  return {
    id,
    source: "saavn",
    title,
    artist,
    album: "Test Album",
    image: "https://example.com/art.jpg",
    duration: 200,
  };
}

test("parseTrendingTab validates supported tabs and defaults to all", () => {
  assert.equal(parseTrendingTab("all"), "all");
  assert.equal(parseTrendingTab("spotify"), "spotify");
  assert.equal(parseTrendingTab("hindi"), "hindi");
  assert.equal(parseTrendingTab("punjabi"), "punjabi");
  assert.equal(parseTrendingTab("tamil"), "tamil");
  assert.equal(parseTrendingTab("UNKNOWN"), "all");
  assert.equal(parseTrendingTab(null), "all");
});

test("extractPrimaryArtist picks the primary artist cleanly", () => {
  assert.equal(extractPrimaryArtist("Cheema Y & Gur Sidhu"), "Cheema Y");
  assert.equal(extractPrimaryArtist("Arijit Singh, Pritam"), "Arijit Singh");
  assert.equal(extractPrimaryArtist("Diljit Dosanjh feat. Sia"), "Diljit Dosanjh");
});

test("resolveEntriesInBatches tries Saavn first, falls back to YouTube, and excludes unresolved", async () => {
  const entries: ChartEntry[] = [
    { title: "Kesariya", artist: "Arijit Singh, Pritam", sourceChart: "spotify", rank: 1 },
    { title: "Missing Song", artist: "Nobody", sourceChart: "apple", rank: 2 },
    { title: "Luxury", artist: "Cheema Y & Gur Sidhu", sourceChart: "apple", rank: 3 },
    { title: "English Hit", artist: "Global Artist", sourceChart: "spotify", rank: 4 },
  ];

  const resolved = await resolveEntriesInBatches(
    entries,
    async (query) => {
      if (query.includes("kesariya")) {
        return [makeTrack("s1", "Kesariya", "Arijit Singh")];
      }
      if (query.includes("luxury")) {
        return [makeTrack("s2", "Luxury", "Cheema Y")];
      }
      return [];
    },
    6,
    async (entry) => {
      if (entry.title === "English Hit") {
        return {
          ...makeTrack("yt1", "English Hit", "Global Artist"),
          source: "youtube",
        };
      }
      return null;
    }
  );

  assert.equal(resolved.length, 3);
  assert.equal(resolved[0].track.id, "s1");
  assert.equal(resolved[0].track.source, "saavn");
  assert.equal(resolved[1].track.id, "s2");
  assert.equal(resolved[2].track.id, "yt1");
  assert.equal(resolved[2].track.source, "youtube");
});

test("rankAndDeduplicateTracks ranks multi-chart overlap at the top and deduplicates", () => {
  const tOverlap = makeTrack("s1", "Kesariya", "Arijit Singh");
  const tSingle = makeTrack("s2", "Solo Hit", "Artist B");

  const ranked = rankAndDeduplicateTracks([
    { track: tSingle, sourceChart: "spotify", rank: 1 },
    { track: tOverlap, sourceChart: "spotify", rank: 4 },
    { track: tOverlap, sourceChart: "apple", rank: 3 },
    { track: tOverlap, sourceChart: "saavn", rank: 2 },
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, "s1");
  assert.equal(ranked[1].id, "s2");
});
