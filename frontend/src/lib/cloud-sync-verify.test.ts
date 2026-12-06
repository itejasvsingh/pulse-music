import assert from "node:assert/strict";
import test from "node:test";
import {
  commitBatchWithTimeout,
  verifyServerPlaylistSync,
} from "./cloud-sync-verify.ts";

test("verifyServerPlaylistSync logs and passes when server count >= expectedCount", async () => {
  const logs: string[] = [];
  const serverCount = await verifyServerPlaylistSync({
    playlistName: "Spotify Liked Songs",
    expectedCount: 122,
    waitForPendingWrites: async () => {},
    getServerTrackCount: async () => 122,
    timeoutMs: 100,
    log: (msg) => logs.push(msg),
  });
  assert.equal(serverCount, 122);
  assert.deepEqual(logs, [
    "[Pulse Firebase] Spotify Liked Songs: wrote 122, server has 122",
  ]);
});

test("verifyServerPlaylistSync throws when server count < expectedCount (mismatch)", async () => {
  const logs: string[] = [];
  await assert.rejects(
    () =>
      verifyServerPlaylistSync({
        playlistName: "Spotify Liked Songs",
        expectedCount: 122,
        waitForPendingWrites: async () => {},
        getServerTrackCount: async () => 58,
        timeoutMs: 100,
        log: (msg) => logs.push(msg),
      }),
    /server has 58 tracks, expected at least 122/
  );
  assert.deepEqual(logs, [
    "[Pulse Firebase] Spotify Liked Songs: wrote 122, server has 58",
  ]);
});

test("verifyServerPlaylistSync throws when waitForPendingWrites times out", async () => {
  await assert.rejects(
    () =>
      verifyServerPlaylistSync({
        playlistName: "Gym",
        expectedCount: 40,
        waitForPendingWrites: () => new Promise<void>(() => {}),
        getServerTrackCount: async () => 40,
        timeoutMs: 25,
        log: () => {},
      }),
    /timed out waiting for server writes after 25ms/
  );
});

test("commitBatchWithTimeout logs start and elapsed ms on success", async () => {
  const logs: string[] = [];
  await commitBatchWithTimeout({
    playlistName: "Spotify Liked Songs",
    batchIndex: 1,
    totalBatches: 2,
    opCount: 100,
    commit: async () => {},
    timeoutMs: 100,
    log: (msg) => logs.push(msg),
  });
  assert.equal(logs.length, 2);
  assert.match(
    logs[0],
    /\[Pulse Firebase\] Spotify Liked Songs: committing batch 1\/2 \(100 ops\)/
  );
  assert.match(
    logs[1],
    /\[Pulse Firebase\] Spotify Liked Songs: committed batch 1\/2 in \d+ ms/
  );
});

test("commitBatchWithTimeout throws 'commit timed out' with playlist name and batch index", async () => {
  await assert.rejects(
    () =>
      commitBatchWithTimeout({
        playlistName: "Spotify Liked Songs",
        batchIndex: 2,
        totalBatches: 3,
        opCount: 100,
        commit: () => new Promise<void>(() => {}),
        timeoutMs: 25,
        log: () => {},
      }),
    /Spotify Liked Songs: batch 2\/3 commit timed out/
  );
});
