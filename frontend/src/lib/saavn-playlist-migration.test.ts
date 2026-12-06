import assert from "node:assert/strict";
import test from "node:test";
import {
  applySaavnReplacementsToLatestPlaylist,
  canMigrateSaavnPlaylistsForAccount,
  deduplicatePlaylistTracksPreferringSaavn,
  findConfidentSaavnMatch,
  findExactTitleArtistSaavnMatch,
  findLooserSaavnMatch,
  getTargetSaavnPlaylistLabel,
  migratePlaylistsToSaavn,
  SAAVN_PLAYLIST_TARGET_LABELS,
  selectTargetSaavnPlaylists,
  type MigratablePlaylistTrack,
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

test("migration selects Gym, the two Spotify IDs, and Spotify Liked Songs", () => {
  const playlists = [
    { id: "gym-local-id", name: "Gym", createdAt: 1, tracks: [] },
    {
      id: "spotify_7m28QleWQtDVWWJ0t9QzRJ",
      name: "Spotify One",
      createdAt: 2,
      tracks: [],
    },
    {
      id: "playlist_spotify_3iAkQBNdvmvmXJ5ppEoRYY",
      name: "Spotify Two",
      createdAt: 3,
      tracks: [],
    },
    {
      id: "spotify_liked_12052026",
      name: "Spotify Liked Songs",
      createdAt: 4,
      tracks: [],
    },
    { id: "other", name: "Other playlist", createdAt: 5, tracks: [] },
    { id: "gym-remix", name: "Gym Remix", createdAt: 6, tracks: [] },
  ];

  const selected = selectTargetSaavnPlaylists(playlists);
  assert.deepEqual(
    selected.map((playlist) => playlist.id),
    [
      "gym-local-id",
      "spotify_7m28QleWQtDVWWJ0t9QzRJ",
      "playlist_spotify_3iAkQBNdvmvmXJ5ppEoRYY",
      "spotify_liked_12052026",
    ]
  );
  assert.deepEqual(
    selected.map(getTargetSaavnPlaylistLabel),
    SAAVN_PLAYLIST_TARGET_LABELS
  );
});

test("confident matching cleans suffixes and requires a clean primary artist and close duration", () => {
  const original = {
    title: "Enemy (angrier)",
    artist: "Imagine Dragons feat. JID",
    duration: 268,
  };
  const match = track("saavn-1", "saavn", "Enemy", "Imagine Dragons, JID", 272);

  assert.equal(findConfidentSaavnMatch(original, [match]), match);
  assert.equal(
    findConfidentSaavnMatch(
      { ...original, title: "Enemy (From the Album)" },
      [match]
    ),
    match
  );
  assert.equal(
    findConfidentSaavnMatch(
      { ...original, title: "Enemy (feat. Guest Artist)" },
      [match]
    ),
    match
  );
  assert.equal(
    findConfidentSaavnMatch(original, [
      track("wrong-title", "saavn", "Enemy Mine", "Imagine Dragons", 268),
    ]),
    null
  );
  assert.equal(
    findConfidentSaavnMatch(original, [
      track("wrong-artist", "saavn", "Enemy", "Another Singer", 268),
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
      track("wrong-duration", "saavn", "Enemy", "Imagine Dragons", 290),
    ]),
    null
  );
});

test("migration replaces matches across all three playlists and preserves unmatched tracks and order", async () => {
  const saavnAlpha = track(
    "saavn-alpha",
    "saavn",
    "Alpha Song",
    "Artist Alpha",
    200
  );
  const saavnBeta = track(
    "saavn-beta",
    "saavn",
    "Beta Song",
    "Artist Beta",
    240
  );
  const saavnGamma = track(
    "saavn-gamma",
    "saavn",
    "Gamma Song",
    "Artist Gamma",
    180
  );
  const unmatched: MigratablePlaylistTrack = track(
    "youtube-unmatched",
    "youtube",
    "Unmatched Song",
    "Unknown Artist",
    220
  );
  const gymTrack: MigratablePlaylistTrack = {
    ...track(
      "youtube-alpha",
      "youtube",
      "Alpha Song (angrier)",
      "Artist Alpha",
      201
    ),
    addedAt: 10,
    order: 0,
  };
  const betaTrack: MigratablePlaylistTrack = {
    ...track(
      "youtube-beta",
      "youtube",
      "Beta Song (From Movie)",
      "Artist Beta, Guest",
      241
    ),
    addedAt: 20,
    order: 0,
  };
  const gammaTrack: MigratablePlaylistTrack = {
    ...track(
      "youtube-gamma",
      "youtube",
      "Gamma Song (Official Video)",
      "Artist Gamma feat. Guest",
      181
    ),
    addedAt: 30,
    order: 0,
  };
  const targets = selectTargetSaavnPlaylists([
    {
      id: "gym-id",
      name: "Gym",
      createdAt: 1,
      tracks: [gymTrack, unmatched],
    },
    {
      id: "spotify_7m28QleWQtDVWWJ0t9QzRJ",
      name: "Spotify One",
      createdAt: 2,
      tracks: [betaTrack],
    },
    {
      id: "spotify_3iAkQBNdvmvmXJ5ppEoRYY",
      name: "Spotify Two",
      createdAt: 3,
      tracks: [gammaTrack],
    },
    {
      id: "not-targeted",
      name: "Other playlist",
      createdAt: 4,
      tracks: [gymTrack],
    },
  ]);
  const queries: string[] = [];
  const delays: number[] = [];
  const result = await migratePlaylistsToSaavn(
    targets,
    async (query) => {
      queries.push(query);
      if (query === "alpha song angrier artist alpha") return [];
      if (query === "alpha song artist alpha") return [saavnAlpha];
      if (query === "beta song from movie artist beta") return [];
      if (query === "beta song artist beta") return [saavnBeta];
      if (query === "gamma song artist gamma") return [saavnGamma];
      return [];
    },
    {
      delay: async (milliseconds) => {
        delays.push(milliseconds);
      },
    }
  );

  assert.equal(queries.length, 6);
  assert.deepEqual(delays, []);
  assert.deepEqual(
    result.map((playlist) => playlist.replacements.length),
    [1, 1, 1]
  );
  assert.deepEqual(
    result[0].tracks.map((item) => item.id),
    ["saavn-alpha", "youtube-unmatched"]
  );
  assert.equal(result[0].tracks[0].source, "saavn");
  assert.equal(result[0].tracks[0].addedAt, 10);
  assert.equal(result[0].tracks[0].order, 0);
  assert.equal(result[0].tracks[1], unmatched);
  assert.deepEqual(
    result.slice(1).map((playlist) => playlist.tracks[0].source),
    ["saavn", "saavn"]
  );
});

test("migration retries transient rate limits with exponential backoff", async () => {
  const original = track(
    "youtube-1",
    "youtube",
    "Retry Song",
    "Retry Artist",
    210
  );
  const match = track(
    "saavn-retry",
    "saavn",
    "Retry Song",
    "Retry Artist",
    211
  );
  const delays: number[] = [];
  let attempts = 0;
  const [result] = await migratePlaylistsToSaavn(
    [{ id: "gym", name: "Gym", createdAt: 1, tracks: [original] }],
    async () => {
      attempts += 1;
      if (attempts < 3) throw new Error("Saavn search failed (429)");
      return [match];
    },
    {
      delay: async () => {
        return;
      },
      retryDelay: async (milliseconds) => {
        delays.push(milliseconds);
      },
    }
  );

  assert.equal(attempts, 3);
  assert.deepEqual(delays, [500, 1000]);
  assert.equal(result.tracks[0].id, "saavn-retry");
});

test("latest cloud playlist additions and order are retained when applying replacements", () => {
  const original = {
    ...track("youtube-old", "youtube", "Old Song", "Old Artist", 200),
    addedAt: 10,
    order: 0,
  };
  const replacement = {
    ...track("saavn-new", "saavn", "Old Song", "Old Artist", 201),
    addedAt: 10,
    order: 0,
  };
  const migrated = {
    id: "gym",
    name: "Gym",
    createdAt: 1,
    tracks: [replacement],
    replacements: [{ oldTrackId: original.id, track: replacement }],
  };
  const latestUnmatched = {
    ...track("youtube-latest", "youtube", "Latest Song", "Latest Artist", 180),
    addedAt: 20,
    order: 0,
  };
  const latestOriginal = { ...original, addedAt: 99, order: 1 };
  const latestPlaylist = {
    id: "gym",
    name: "Gym",
    createdAt: 1,
    tracks: [latestUnmatched, latestOriginal],
  };

  const result = applySaavnReplacementsToLatestPlaylist(
    latestPlaylist,
    migrated
  );
  assert.deepEqual(
    result.tracks.map((item) => item.id),
    ["youtube-latest", "saavn-new"]
  );
  assert.deepEqual(
    result.tracks.map((item) => item.order),
    [0, 1]
  );
  assert.equal(result.tracks[1].addedAt, 99);
  assert.equal(result.replacements.length, 1);
});

test("failed Saavn lookups are reported and leave the original track intact", async () => {
  const original = track(
    "youtube-1",
    "youtube",
    "Unavailable Song",
    "Unavailable Artist",
    180
  );
  const failures: string[] = [];
  const [result] = await migratePlaylistsToSaavn(
    [{ id: "gym", name: "Gym", createdAt: 1, tracks: [original] }],
    async () => {
      throw new Error("Saavn search failed (503)");
    },
    {
      delay: async () => {},
      retryDelay: async () => {},
      onSearchError: (query) => failures.push(query),
    }
  );

  assert.deepEqual(failures, ["unavailable song unavailable artist"]);
  assert.equal(result.tracks[0], original);
  assert.equal(result.replacements.length, 0);
});

test("findLooserSaavnMatch matches title containment and +-10s duration while rejecting different artists", () => {
  const original = track("yt-loose", "youtube", "Husn", "Anuv Jain", 218);
  const wrongArtist = track(
    "saavn-wrong",
    "saavn",
    "Husn (Slowed & Reverb)",
    "Other Singer",
    224
  );
  const rightArtistLoose = track(
    "saavn-right",
    "saavn",
    "Husn (Slowed & Reverb)",
    "Anuv Jain",
    226
  );
  const tooFarDuration = track(
    "saavn-far",
    "saavn",
    "Husn (Slowed & Reverb)",
    "Anuv Jain",
    240
  );

  assert.equal(findConfidentSaavnMatch(original, [wrongArtist, rightArtistLoose]), null);
  assert.equal(findLooserSaavnMatch(original, [wrongArtist, tooFarDuration]), null);
  assert.equal(
    findLooserSaavnMatch(original, [wrongArtist, tooFarDuration, rightArtistLoose])?.id,
    "saavn-right"
  );
});

test("Pass 3 (findExactTitleArtistSaavnMatch) accepts 25s duration gap on exact stripped title + artist, rejects different artist", async () => {
  const original = track(
    "yt-intro",
    "youtube",
    "Husn (Official Music Video)",
    "Anuv Jain",
    243
  );
  const wrongArtist = track("saavn-diff-artist", "saavn", "Husn", "Other Singer", 218);
  const gap25s = track("saavn-25s-gap", "saavn", "Husn", "Anuv Jain", 218);

  assert.equal(findLooserSaavnMatch(original, [wrongArtist, gap25s]), null);
  assert.equal(findExactTitleArtistSaavnMatch(original, [wrongArtist]), null);
  assert.equal(findExactTitleArtistSaavnMatch(original, [wrongArtist, gap25s])?.id, "saavn-25s-gap");

  const [migrated] = await migratePlaylistsToSaavn(
    [{ id: "gym", name: "Gym", createdAt: 1, tracks: [original] }],
    async () => [wrongArtist, gap25s],
    { delay: async () => {}, retryDelay: async () => {} }
  );
  assert.equal(migrated.tracks[0].id, "saavn-25s-gap");
  assert.equal(migrated.tracks[0].source, "saavn");
});

test("selectTargetSaavnPlaylists matches 'The one' case-insensitively and migratePlaylistsToSaavn falls back to title-only query", async () => {
  const original = track(
    "yt-the-one",
    "youtube",
    "Husn (Official Video)",
    "Anuv Jain",
    218
  );
  const saavnMatch = track("saavn-the-one", "saavn", "Husn", "Anuv Jain", 218);

  const selected = selectTargetSaavnPlaylists([
    { id: "random-uuid", name: "The one", createdAt: 1, tracks: [original] },
    { id: "other", name: "Chill", createdAt: 2, tracks: [] },
  ]);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].name, "The one");

  const queriesSeen: string[] = [];
  const [migrated] = await migratePlaylistsToSaavn(
    selected,
    async (query) => {
      queriesSeen.push(query);
      return query === "husn" ? [saavnMatch] : [];
    },
    { delay: async () => {}, retryDelay: async () => {} }
  );

  assert.ok(queriesSeen.includes("husn anuv jain"));
  assert.ok(queriesSeen.includes("husn"));
  assert.equal(migrated.tracks[0].id, "saavn-the-one");
  assert.equal(migrated.tracks[0].source, "saavn");
});

test("Pass 4 strips YouTube pipe/feat noise and accepts top close-title Saavn fallback when artist differs", async () => {
  const original = track(
    "yt-pipe",
    "youtube",
    "Kesariya | Brahmastra | Official Video ft. Arijit",
    "Sony Music India",
    270
  );
  const saavnMatch = track(
    "saavn-kesariya",
    "saavn",
    "Kesariya (From \"Brahmastra\")",
    "Pritam, Arijit Singh",
    268
  );

  const queriesSeen: string[] = [];
  const [migrated] = await migratePlaylistsToSaavn(
    [{ id: "pl-1", name: "The one", createdAt: 1, tracks: [original] }],
    async (query) => {
      queriesSeen.push(query);
      return query === "kesariya" ? [saavnMatch] : [];
    },
    { delay: async () => {}, retryDelay: async () => {} }
  );

  assert.ok(queriesSeen.includes("kesariya"));
  assert.equal(migrated.tracks[0].id, "saavn-kesariya");
  assert.equal(migrated.tracks[0].source, "saavn");
});

test("multi-artist comma-separated strings match when any individual artist overlaps", () => {
  const pritamTrack = track(
    "yt-pritam",
    "youtube",
    "Tera Hone Laga Hoon",
    "Pritam, Atif Aslam",
    296
  );
  const atifOnly = track(
    "saavn-atif",
    "saavn",
    "Tera Hone Laga Hoon",
    "Atif Aslam, Alisha Chinai",
    296
  );
  const wrongArtist = track(
    "saavn-other",
    "saavn",
    "Tera Hone Laga Hoon",
    "Unknown Cover Band",
    296
  );

  assert.equal(findConfidentSaavnMatch(pritamTrack, [wrongArtist]), null);
  assert.equal(
    findConfidentSaavnMatch(pritamTrack, [wrongArtist, atifOnly])?.id,
    "saavn-atif"
  );
});

test("deduplicatePlaylistTracksPreferringSaavn removes duplicate title+artist and keeps Saavn version", () => {
  const ytDup1 = track("yt-ajab-1", "youtube", "Ajab Si", "KK, Vishal-Shekhar", 241);
  const saavn = track("saavn-ajab", "saavn", "Ajab Si", "KK", 241);
  const ytDup2 = track("yt-ajab-2", "youtube", "Ajab Si (Video)", "KK", 245);
  const other = track("saavn-other", "saavn", "Kasoor", "Prateek Kuhad", 197);

  const deduped = deduplicatePlaylistTracksPreferringSaavn<MigratablePlaylistTrack>([
    ytDup1,
    saavn,
    ytDup2,
    other,
  ]);
  assert.deepEqual(
    deduped.map((t) => t.id),
    ["saavn-ajab", "saavn-other"]
  );
  assert.deepEqual(
    deduped.map((t) => t.order),
    [0, 1]
  );
});
