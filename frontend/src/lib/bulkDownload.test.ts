import assert from "node:assert/strict";
import test from "node:test";
import { runBulkDownload } from "./bulkDownload.ts";
import type { Track } from "./types.ts";

function makeTrack(id: string): Track {
  return {
    id,
    source: "saavn",
    title: `Song ${id}`,
    artist: "Artist",
    album: "Album",
    image: "",
    duration: 180,
  };
}

test("runBulkDownload skips already downloaded tracks and limits concurrency", async () => {
  const tracks = ["1", "2", "3", "4", "5", "2"].map(makeTrack);
  const already = new Set(["1", "4"]);

  let inFlight = 0;
  let maxInFlight = 0;
  const downloaded: string[] = [];

  const result = await runBulkDownload({
    tracks,
    alreadyDownloadedIds: already,
    concurrency: 2,
    downloadOne: async (t) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      if (t.id === "3") {
        inFlight -= 1;
        throw new Error("CDN 503");
      }
      downloaded.push(t.id);
      inFlight -= 1;
    },
  });

  assert.equal(result.total, 3); // tracks 2, 3, 5 (1 & 4 skipped, duplicate 2 deduped)
  assert.equal(result.completed, 2);
  assert.equal(result.failed, 1);
  assert.equal(result.failures[0].track.id, "3");
  assert.equal(result.failures[0].error, "CDN 503");
  assert.ok(maxInFlight <= 2);
  assert.deepEqual(downloaded.sort(), ["2", "5"]);
});

test("runBulkDownload stops cleanly on AbortSignal", async () => {
  const tracks = ["a", "b", "c", "d"].map(makeTrack);
  const controller = new AbortController();
  const started: string[] = [];

  const result = await runBulkDownload({
    tracks,
    alreadyDownloadedIds: new Set(),
    concurrency: 1,
    signal: controller.signal,
    downloadOne: async (t) => {
      started.push(t.id);
      await new Promise((r) => setTimeout(r, 10));
      controller.abort();
    },
  });

  assert.equal(result.cancelled, true);
  assert.equal(started.length, 1);
});
