import assert from "node:assert/strict";
import { test } from "node:test";
import { isExactTrackMatch } from "./matcher.ts";
import { readYouTubeTitle } from "./youtube-backup.ts";

const read = (title: string, artist: string) => readYouTubeTitle({ title, artist, duration: 200 });

test("reads the song and artist out of a video title", () => {
  assert.deepEqual(read("Ed Sheeran - Shape of You (Official Music Video)", "Ed Sheeran")[1], {
    title: "Shape of You",
    artist: "Ed Sheeran",
    duration: 0,
  });
  assert.equal(read("Luis Fonsi - Despacito ft. Daddy Yankee", "LuisFonsiVEVO")[1].title, "Despacito");
  assert.deepEqual(read("Starboy", "The Weeknd - Topic"), [{ title: "Starboy", artist: "The Weeknd", duration: 200 }]);
});

test("another version is not the same song", () => {
  const original = { title: "Kangana Tera Ni", artist: "Dr Zeus", duration: 0 };
  for (const wanted of read("kangana tera ni (sped up)", "Dr Zeus")) assert.equal(isExactTrackMatch(original, wanted), false);
  for (const wanted of read("Dr Zeus - Kangana Tera Ni", "Dr Zeus").slice(1)) assert.equal(isExactTrackMatch(original, wanted), true);
});
