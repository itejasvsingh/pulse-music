import assert from "node:assert/strict";
import { test } from "node:test";
import { artistFromSongs, matchingAlbums, matchingArtist, uniqueSongs } from "./search-results.ts";
import type { Track } from "./types.ts";

const song = (id: string, title: string, artist: string, duration = 200): Track => ({
  id,
  source: "saavn",
  title,
  artist,
  album: "",
  image: "",
  duration,
});
const titles = (tracks: Track[]) => tracks.map((t) => t.id);

test("shows a song once even when albums and providers repeat it", () => {
  assert.deepEqual(
    titles(
      uniqueSongs([
        song("1", 'Tu Mil Jaaye (From "KING")', "Sachin-Jigar, Arijit Singh", 315),
        song("2", "Tu Mil Jaaye", "Sachin-Jigar, Arijit Singh", 315),
        song("3", "Do I Wanna Know?", "Arctic Monkeys", 273),
        song("4", "Do I Wanna Know? (Official Video)", "Arctic Monkeys", 266),
      ])
    ),
    ["1", "3"]
  );
});

test("keeps different songs with the same name, and long remixes", () => {
  assert.equal(uniqueSongs([song("1", "Stay", "Rihanna"), song("2", "Stay", "Justin Bieber")]).length, 2);
  assert.equal(uniqueSongs([song("1", "Stay", "Rihanna", 200), song("2", "Stay", "Rihanna", 340)]).length, 2);
});

test("does not merge titles in other scripts", () => {
  assert.equal(uniqueSongs([song("1", "तुम ही हो", "अरिजीत सिंह"), song("2", "केसरिया", "अरिजीत सिंह")]).length, 2);
});

test("finds the artist only when the search is for one", () => {
  const artists = [
    { id: "a", name: "The Weeknd", image: "" },
    { id: "b", name: "The Blinding Lights", image: "" },
  ];
  assert.equal(matchingArtist("the weeknd", artists)?.id, "a");
  assert.equal(matchingArtist("the wee", artists)?.id, "a");
  assert.equal(matchingArtist("blinding lights", artists), null);
});

test("knows the artist from the songs when several are theirs", () => {
  const songs = [song("1", "Starboy", "The Weeknd, Daft Punk"), song("2", "Timeless", "The Weeknd"), song("3", "Cry", "The Weeknd")];
  assert.equal(artistFromSongs("the weeknd", songs)?.name, "The Weeknd");
  assert.equal(artistFromSongs("starboy", songs), null);
  assert.equal(artistFromSongs("the weeknd", songs.slice(0, 2)), null);
});

test("shows an artist's own albums, or albums named like the search", () => {
  const album = (id: string, title: string, subtitle: string) => ({
    id, title, subtitle, image: "", source: "saavn" as const,
  });
  const albums = [album("1", "Starboy", "The Weeknd"), album("2", "The Weeknd Tribute", "Someone")];
  assert.deepEqual(matchingAlbums("the weeknd", { id: "a", name: "The Weeknd", image: "" }, albums).map((a) => a.id), ["1"]);
  assert.deepEqual(matchingAlbums("starboy", null, albums).map((a) => a.id), ["1"]);
});
