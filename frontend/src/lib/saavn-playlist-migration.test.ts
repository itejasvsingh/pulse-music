import assert from "node:assert/strict";
import test from "node:test";
import {
  canMigrateSaavnPlaylistsForAccount,
  findConfidentSaavnMatch,
  migratePlaylistsToSaavn,
} from "./saavn-playlist-migration.ts";
import type { Track } from "./types.ts";

function track(
  id: string,
  source: Track["source"],
  title: string,
  artist: string,
  duration: number
): Track {
  return {
    id,
    source,
    title,
    artist,
    album: "Album",
    image: `https://example.com/${id}.jpg`,
    duration,
  };
}

test("Saavn playlist migration is enabled only for the target phone account", () => {
  assert.equal(
    canMigrateSaavnPlaylistsForAccount({
      email: "phone_8130595547@phone.pulse.app",
    }),
    true
  );
  assert.equal(
    canMigrateSaavnPlaylistsForAccount(
      { email: "linked@example.com" },
      "+91 8130595547"
    ),
    true
  );
  assert.equal(
    canMigrateSaavnPlaylistsForAccount({
      email: "phone_9999999999@phone.pulse.app",
    }),
    false
  );
  assert.equal(canMigrateSaavnPlaylistsForAccount(null), false);
});

test("confident Saavn matching requires a clean title, artist, and close duration", () => {
  const original = {
    title: "Kesariya (Official Video)",
    artist: "Arijit Singh",
    duration: 268,
  };
  const match = track(
    "saavn-1",
    "saavn",
    "Kesariya",
    "Pritam, Arijit Singh",
    272
  );

  assert.equal(findConfidentSaavnMatch(original, [match]), match);
  assert.equal(
    findConfidentSaavnMatch(original, [
      track("wrong-title", "saavn", "Kesariya Tera Ishq", "Arijit Singh", 268),
    ]),
    null
  );
  assert.equal(
    findConfidentSaavnMatch(original, [
      track("wrong-artist", "saavn", "Kesariya", "Another Singer", 268),
    ]),
    null
  );
  assert.equal(
    findConfidentSaavnMatch(
      { ...original, artist: "Unknown Artist" },
      [match]
    ),
    null
  );
  assert.equal(
    findConfidentSaavnMatch(original, [
      track("wrong-duration", "saavn", "Kesariya", "Arijit Singh", 290),
    ]),
    null
  );
});

test("migration preserves order and unmatched tracks without adding duplicate Saavn entries", async () => {
  const existingSaavn = track("saavn-1", "saavn", "Kesariya", "Arijit Singh", 268);
  const original = track(
    "youtube-1",
    "youtube",
    "Kesariya (Official Video)",
    "Arijit Singh",
    269
  );
  const unmatched = track(
    "youtube-2",
    "youtube",
    "Different Song",
    "Unknown Artist",
    220
  );
  let searchCalls = 0;
  let delayCalls = 0;

  const result = await migratePlaylistsToSaavn(
    [
      {
        id: "playlist-1",
        name: "Mix",
        createdAt: 1,
        tracks: [original, unmatched],
      },
      {
        id: "playlist-2",
        name: "Already has match",
        createdAt: 2,
        tracks: [existingSaavn, original],
      },
    ],
    async (query) => {
      searchCalls += 1;
      if (query === "kesariya arijit singh") return [existingSaavn];
      return [];
    },
    { delay: async () => void (delayCalls += 1) }
  );

  assert.equal(searchCalls, 2);
  assert.equal(delayCalls, 1);
  assert.deepEqual(result[0].tracks.map((item) => item.id), [
    "saavn-1",
    "youtube-2",
  ]);
  assert.equal(result[0].tracks[0].source, "saavn");
  assert.equal(result[0].tracks[1], unmatched);
  assert.equal(result[0].replacements[0].oldTrackId, "youtube-1");
  assert.deepEqual(result[1].tracks.map((item) => item.id), [
    "saavn-1",
    "youtube-1",
  ]);
  assert.equal(result[1].replacements.length, 0);
});

test("migration throttles unique Saavn searches and reports progress", async () => {
  const items = [
    track("youtube-1", "youtube", "Song One", "Artist One", 180),
    track("youtube-2", "youtube", "Song Two", "Artist Two", 190),
  ];
  const delays: number[] = [];
  const progress: Array<{ searched: number; total: number }> = [];
  const result = await migratePlaylistsToSaavn(
    [{ id: "playlist-1", name: "Mix", createdAt: 1, tracks: items }],
    async () => [],
    {
      delay: async (milliseconds) => {
        delays.push(milliseconds);
      },
      onProgress: (next) => progress.push(next),
    }
  );

  assert.deepEqual(delays, [350]);
  assert.deepEqual(progress, [
    { searched: 1, total: 2 },
    { searched: 2, total: 2 },
  ]);
  assert.deepEqual(result[0].tracks, items);
});
