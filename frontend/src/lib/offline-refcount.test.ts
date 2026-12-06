import assert from "node:assert/strict";
import test from "node:test";
import { shouldDeleteOfflineTrack } from "./offline-refcount.ts";

test("shouldDeleteOfflineTrack keeps offline data if track is still liked", () => {
  assert.equal(
    shouldDeleteOfflineTrack("t1", {
      likedIds: new Set(["t1"]),
      remainingPlaylistTrackIds: new Set(),
    }),
    false
  );
});

test("shouldDeleteOfflineTrack keeps offline data if track is in another playlist", () => {
  assert.equal(
    shouldDeleteOfflineTrack("t1", {
      likedIds: new Set(),
      remainingPlaylistTrackIds: new Set(["t1", "t2"]),
    }),
    false
  );
});

test("shouldDeleteOfflineTrack deletes offline data when unreferenced elsewhere", () => {
  assert.equal(
    shouldDeleteOfflineTrack("t1", {
      likedIds: new Set(["t2"]),
      remainingPlaylistTrackIds: new Set(["t3"]),
    }),
    true
  );
});
