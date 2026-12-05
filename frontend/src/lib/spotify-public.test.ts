import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SPOTIFY_PLAYLIST_IDS,
  extractSpotifyPlaylistId,
  extractSpotifyPlaylistIds,
  parseSpotifyEmbedNextData,
  resolveSpotifyTracksToYouTube,
} from "./spotify-public.ts";
import type { Track } from "./types.ts";

test("extractSpotifyPlaylistId and extractSpotifyPlaylistIds extract both default playlists", () => {
  assert.equal(
    extractSpotifyPlaylistId(
      "https://open.spotify.com/playlist/7m28QleWQtDVWWJ0t9QzRJ?si=abc123"
    ),
    "7m28QleWQtDVWWJ0t9QzRJ"
  );
  assert.equal(
    extractSpotifyPlaylistId(
      "https://open.spotify.com/playlist/3iAkQBNdvmvmXJ5ppEoRYY"
    ),
    "3iAkQBNdvmvmXJ5ppEoRYY"
  );
  assert.deepEqual(extractSpotifyPlaylistIds(""), [
    ...DEFAULT_SPOTIFY_PLAYLIST_IDS,
  ]);
  assert.deepEqual(
    extractSpotifyPlaylistIds([
      "https://open.spotify.com/playlist/7m28QleWQtDVWWJ0t9QzRJ",
      "3iAkQBNdvmvmXJ5ppEoRYY",
    ]),
    ["7m28QleWQtDVWWJ0t9QzRJ", "3iAkQBNdvmvmXJ5ppEoRYY"]
  );
});

test("parseSpotifyEmbedNextData extracts title, cover image, and tracks", () => {
  const fakeHtml = `
    <html><head></head><body>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          state: {
            data: {
              entity: {
                name: "Late Night Vibes",
                coverArt: {
                  sources: [
                    { url: "https://i.scdn.co/small.jpg", width: 300 },
                    { url: "https://i.scdn.co/large.jpg", width: 640 },
                  ],
                },
                trackList: [
                  { title: "Gehra Hua", subtitle: "Arijit Singh", duration: 215000 },
                  { title: "Arz Kiya Hai", subtitle: "Anuv Jain", duration: 190000 },
                ],
              },
            },
          },
        },
      },
    })}</script>
    </body></html>
  `;

  const parsed = parseSpotifyEmbedNextData(fakeHtml);
  assert.equal(parsed.title, "Late Night Vibes");
  assert.equal(parsed.image, "https://i.scdn.co/large.jpg");
  assert.deepEqual(parsed.tracks, [
    { title: "Gehra Hua", artist: "Arijit Singh", duration: 215 },
    { title: "Arz Kiya Hai", artist: "Anuv Jain", duration: 190 },
  ]);
});

test("resolveSpotifyTracksToYouTube maps tracks to YouTube videoIds", async () => {
  const fakeSearch = async (q: string): Promise<Track[]> => {
    if (q.includes("Gehra Hua")) {
      return [
        {
          id: "ytVidGehra1",
          source: "youtube",
          title: "Gehra Hua",
          artist: "Arijit Singh",
          album: "YouTube Music",
          image: "https://i.ytimg.com/vi/ytVidGehra1/hqdefault.jpg",
          duration: 215,
        },
      ];
    }
    return [
      {
        id: "ytVidArz222",
        source: "youtube",
        title: "Arz Kiya Hai",
        artist: "Anuv Jain",
        album: "YouTube Music",
        image: "https://i.ytimg.com/vi/ytVidArz222/hqdefault.jpg",
        duration: 190,
      },
    ];
  };

  const matched = await resolveSpotifyTracksToYouTube(
    [
      { title: "Gehra Hua", artist: "Arijit Singh", duration: 215 },
      { title: "Arz Kiya Hai", artist: "Anuv Jain", duration: 190 },
    ],
    fakeSearch,
    2
  );

  assert.equal(matched.length, 2);
  assert.equal(matched[0].id, "ytVidGehra1");
  assert.equal(matched[0].source, "youtube");
  assert.equal(matched[1].id, "ytVidArz222");
  assert.equal(matched[1].source, "youtube");
});
