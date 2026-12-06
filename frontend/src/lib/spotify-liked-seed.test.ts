import assert from "node:assert/strict";
import test from "node:test";
import {
  deduplicateTracksByTitleArtist,
  normalizeLikedTrackQueries,
  parseExportifyCsv,
  resolveTrackQueriesToYouTube,
  SPOTIFY_LIKED_PLAYLIST_KEY,
} from "./spotify-liked-seed.ts";
import { PRE_RESOLVED_SPOTIFY_LIKED_TRACKS } from "./spotify-liked-seed-tracks.ts";
import type { Track } from "./types.ts";

test("normalizeLikedTrackQueries trims, filters short/UI strings, and deduplicates case-insensitively", () => {
  const out = normalizeLikedTrackQueries([
    "  So High  ",
    "so   high",
    "",
    "ab",
    "Play",
    "Liked Songs",
    "Q What do you want to play?",
    "Cradles",
    "Play Date",
  ]);
  assert.deepEqual(out, ["So High", "Cradles", "Play Date"]);
  assert.equal(SPOTIFY_LIKED_PLAYLIST_KEY, "spotify_liked_12052026");
});

test("resolveTrackQueriesToYouTube deduplicates videoIds and skips failed or empty queries", async () => {
  const fakeSearch = async (q: string): Promise<Track[]> => {
    if (q === "Failing Track") {
      throw new Error("search error");
    }
    if (q === "Missing Track") {
      return [];
    }
    if (q === "Duplicate Query") {
      return [
        {
          id: "yt111",
          source: "youtube",
          title: "So High",
          artist: "Sidhu Moose Wala",
          album: "YouTube Music",
          image: "https://i.ytimg.com/vi/yt111/hqdefault.jpg",
          duration: 210,
        },
      ];
    }
    return [
      {
        id: "yt111",
        source: "youtube",
        title: q,
        artist: "Artist",
        album: "YouTube Music",
        image: "https://i.ytimg.com/vi/yt111/hqdefault.jpg",
        duration: 200,
      },
    ];
  };

  const tracks = await resolveTrackQueriesToYouTube(
    ["So High", "Failing Track", "Missing Track", "Duplicate Query"],
    fakeSearch,
    2
  );

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, "yt111");
  assert.equal(tracks[0].source, "youtube");
});

test("PRE_RESOLVED_SPOTIFY_LIKED_TRACKS contains >100 unique YouTube tracks with valid images", () => {
  assert.ok(PRE_RESOLVED_SPOTIFY_LIKED_TRACKS.length > 100);
  const ids = new Set<string>();
  for (const track of PRE_RESOLVED_SPOTIFY_LIKED_TRACKS) {
    assert.equal(track.source, "youtube");
    assert.ok(track.id.length > 0);
    assert.ok(track.image.startsWith("https://"));
    assert.ok(!ids.has(track.id), `Duplicate track id: ${track.id}`);
    ids.add(track.id);
  }
});

test("deduplicateTracksByTitleArtist removes duplicate normalized title+artist across different IDs", () => {
  const tracks: Track[] = [
    {
      id: "yt1",
      source: "youtube",
      title: "So High (Official Video)",
      artist: "Sidhu Moose Wala",
      album: "YouTube Music",
      image: "https://i.ytimg.com/vi/yt1/hqdefault.jpg",
      duration: 210,
    },
    {
      id: "yt2",
      source: "youtube",
      title: "So High",
      artist: "Sidhu Moose Wala",
      album: "YouTube Music",
      image: "https://i.ytimg.com/vi/yt2/hqdefault.jpg",
      duration: 210,
    },
  ];
  const deduped = deduplicateTracksByTitleArtist(tracks);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, "yt1");
});

test("parseExportifyCsv parses Exportify headers, quoted commas, and duration ms", () => {
  const csv = [
    'Track Name,Artist Name(s),Duration (ms)',
    '"Cradles, Pt. 2",Sub Urban,209000',
    'Play Date,"Melanie Martinez; Another Artist",179000',
    '"Cradles, Pt. 2",Sub Urban,209000',
  ].join("\n");
  const rows = parseExportifyCsv(csv);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    title: "Cradles, Pt. 2",
    artist: "Sub Urban",
    duration: 209,
  });
  assert.deepEqual(rows[1], {
    title: "Play Date",
    artist: "Melanie Martinez, Another Artist",
    duration: 179,
  });
});
