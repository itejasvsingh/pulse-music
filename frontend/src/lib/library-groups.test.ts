import assert from "node:assert/strict";
import { test } from "node:test";
import { savedAlbums, savedArtists, summarizePlaylist } from "./library-groups.ts";
import type { Track } from "./types.ts";

const song = (id: string, artist: string, album = "", image = `${id}.jpg`): Track => ({
  id, source: "saavn", title: `Song ${id}`, artist, album, image, duration: 200,
});

test("groups saved songs by album and by main artist", () => {
  const songs = [
    song("1", "The Weeknd", "Starboy"),
    song("2", "The Weeknd, Daft Punk", "Starboy"),
    song("3", "Anuv Jain", "YouTube"),
    song("3", "Anuv Jain", "YouTube"),
  ];
  assert.deepEqual(savedAlbums(songs).map((a) => [a.title, a.subtitle, a.tracks.length]), [["Starboy", "The Weeknd", 2]]);
  assert.deepEqual(savedArtists(songs).map((a) => [a.title, a.subtitle]), [["The Weeknd", "2 songs"], ["Anuv Jain", "1 song"]]);
});

test("a playlist counts as downloaded only when every song is", () => {
  const list = { id: 1, name: "Late drive" };
  const songs = [song("1", "A"), song("2", "B")];
  assert.equal(summarizePlaylist(list, songs, new Set(["1", "2"])).downloaded, true);
  assert.equal(summarizePlaylist(list, songs, new Set(["1"])).downloaded, false);
  assert.equal(summarizePlaylist(list, [], new Set()).downloaded, false);
  assert.equal(summarizePlaylist(list, null, new Set()).count, null);
});
