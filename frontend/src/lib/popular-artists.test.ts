import assert from "node:assert/strict";
import { test } from "node:test";
import { chartArtistNames } from "./popular-artists.ts";
import type { Track } from "./types.ts";

const song = (id: string, artist: string): Track => ({
  id, source: "saavn", title: id, artist, album: "", image: "", duration: 200,
});

test("ranks artists by their number of songs in the chart", () => {
  const chart = [song("1", "Pritam, Arijit Singh"), song("2", "Anuv Jain"), song("3", "Arijit Singh"), song("4", "YouTube")];
  assert.deepEqual(chartArtistNames(chart, 3), ["Arijit Singh", "Pritam", "Anuv Jain"]);
});
