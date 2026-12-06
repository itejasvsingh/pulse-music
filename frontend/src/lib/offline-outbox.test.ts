import assert from "node:assert/strict";
import test from "node:test";
import {
  enqueueOutboxOperation,
  replayOutboxOperations,
  type OutboxStore,
  type SyncOutboxRecord,
} from "./offline-outbox.ts";

function createInMemoryOutboxStore(): {
  store: OutboxStore;
  rows: SyncOutboxRecord[];
} {
  let nextId = 1;
  const rows: SyncOutboxRecord[] = [];
  const store: OutboxStore = {
    async add(record) {
      const id = nextId++;
      rows.push({ ...record, id });
      return id;
    },
    async listByUid(uid) {
      return rows.filter((r) => r.uid === uid).map((r) => ({ ...r }));
    },
    async remove(id) {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx >= 0) rows.splice(idx, 1);
    },
    async updateAttempt(id, attempts, lastError) {
      const row = rows.find((r) => r.id === id);
      if (row) {
        row.attempts = attempts;
        row.lastError = lastError;
      }
    },
  };
  return { store, rows };
}

test("enqueues and replays offline sync outbox operations in FIFO order", async () => {
  const { store, rows } = createInMemoryOutboxStore();

  await enqueueOutboxOperation(store, "user-1", "toggle_like", {
    trackId: "t1",
  });
  await enqueueOutboxOperation(store, "user-1", "add_playlist_track", {
    playlistId: "pl-1",
    trackId: "t2",
  });
  await enqueueOutboxOperation(store, "user-2", "delete_download_manifest", {
    trackId: "t3",
  });

  const executed: string[] = [];
  const result = await replayOutboxOperations(store, "user-1", async (entry) => {
    executed.push(`${entry.op}:${String(entry.payload.trackId)}`);
  });

  assert.equal(result.processed, 2);
  assert.equal(result.succeeded, 2);
  assert.equal(result.failed, 0);
  assert.deepEqual(executed, ["toggle_like:t1", "add_playlist_track:t2"]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.uid, "user-2");
});

test("retains failed outbox operations with incremented attempts", async () => {
  const { store, rows } = createInMemoryOutboxStore();

  await enqueueOutboxOperation(store, "user-1", "delete_download_manifest", {
    trackId: "t1",
  });
  await enqueueOutboxOperation(store, "user-1", "toggle_like", {
    trackId: "t2",
  });

  const result = await replayOutboxOperations(store, "user-1", async (entry) => {
    if (entry.op === "delete_download_manifest") {
      throw new Error("Network still offline");
    }
  });

  assert.equal(result.processed, 2);
  assert.equal(result.succeeded, 1);
  assert.equal(result.failed, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.op, "delete_download_manifest");
  assert.equal(rows[0]?.attempts, 1);
  assert.equal(rows[0]?.lastError, "Network still offline");
});
