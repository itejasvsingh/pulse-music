import assert from "node:assert/strict";
import test from "node:test";
import { parsePlaylistUrl, pickStrictTrackMatch } from "./playlist-import.ts";
import type { Track } from "./types.ts";

test("parsePlaylistUrl parses Spotify and YouTube Music playlist URLs", () => {
  assert.deepEqual(
    parsePlaylistUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123"),
    { provider: "spotify", id: "37i9dQZF1DXcBWIGoYBM5M" }
  );
  assert.deepEqual(
    parsePlaylistUrl("https://music.youtube.com/playlist?list=PL1234567890abcdef"),
    { provider: "youtube", id: "PL1234567890abcdef" }
  );
  assert.deepEqual(
    parsePlaylistUrl("https://www.youtube.com/playlist?list=OLAK5uy_kExampleList123"),
    { provider: "youtube", id: "OLAK5uy_kExampleList123" }
  );
  assert.equal(parsePlaylistUrl("https://open.spotify.com/track/123"), null);
  assert.equal(parsePlaylistUrl("not a url"), null);
});

test("pickStrictTrackMatch reuses isStrictTrackMatch for playlist import", () => {
  const candidates: Track[] = [
    {
      id: "wrong",
      source: "saavn",
      title: "Kesariya Slowed Reverb",
      artist: "LoFi Maker",
      album: "",
      image: "",
      duration: 310,
    },
    {
      id: "right",
      source: "saavn",
      title: "Kesariya",
      artist: "Pritam, Arijit Singh",
      album: "Brahmastra",
      image: "",
      duration: 268,
    },
  ];
  const matched = pickStrictTrackMatch(
    candidates,
    "Kesariya (Official Video)",
    "Arijit Singh",
    270
  );
  assert.equal(matched?.id, "right");
});
