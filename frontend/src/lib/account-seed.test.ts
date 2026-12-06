import assert from "node:assert/strict";
import test from "node:test";
import {
  filterOutRemovedTracks,
  findExistingCloudPlaylistId,
  getNonTargetSeededPlaylistIdsToRemove,
  isMatchingPhoneAccount,
  isPrimarySeedAccount,
  normalizePlaylistKey,
  PRIMARY_SEED_UID,
} from "./account-seed.ts";

test("isMatchingPhoneAccount matches synthetic phone email, phoneNumber, or profilePhone for 8130595547", () => {
  assert.equal(
    isMatchingPhoneAccount({ email: "phone_8130595547@phone.pulse.app" }),
    true
  );
  assert.equal(
    isMatchingPhoneAccount({ email: "user@example.com", phoneNumber: "+918130595547" }),
    true
  );
  assert.equal(
    isMatchingPhoneAccount({ email: "user@example.com" }, "8130595547", "8130595547"),
    true
  );
  assert.equal(
    isMatchingPhoneAccount({ email: "phone_9999999999@phone.pulse.app" }),
    false
  );
  assert.equal(isMatchingPhoneAccount(null), false);
});

test("isPrimarySeedAccount matches uid, primary emails, and phone 8130595547", () => {
  assert.equal(isPrimarySeedAccount({ uid: PRIMARY_SEED_UID }), true);
  assert.equal(
    isPrimarySeedAccount({ email: "tejasvsingh001@gmail.com" }),
    true
  );
  assert.equal(
    isPrimarySeedAccount({ email: "phone_8130595547@phone.pulse.app" }),
    true
  );
  assert.equal(
    isPrimarySeedAccount({ uid: "other-uid", email: "other@example.com" }, "8130595547"),
    true
  );
  assert.equal(
    isPrimarySeedAccount({ uid: "other-uid", email: "other@example.com" }, "9999999999"),
    false
  );
  assert.equal(isPrimarySeedAccount(null), false);
});

test("normalizePlaylistKey and findExistingCloudPlaylistId deduplicate deterministically", () => {
  assert.equal(
    normalizePlaylistKey("spotify_7m28QleWQtDVWWJ0t9QzRJ"),
    "spotify_7m28qlewqtdvwwj0t9qzrj"
  );
  assert.equal(
    normalizePlaylistKey("spotify_liked_12052026"),
    "spotify_liked_12052026"
  );

  const existing = [
    { id: "spotify_liked_12052026", name: "Spotify Liked Songs" },
    { id: "local-1", name: "Gym Mix" },
  ];

  assert.equal(
    findExistingCloudPlaylistId(existing, "spotify_liked_12052026", "Spotify Liked Songs"),
    "spotify_liked_12052026"
  );
  assert.equal(
    findExistingCloudPlaylistId(existing, "spotify_3iAkQBNdvmvmXJ5ppEoRYY", "gym mix"),
    "local-1"
  );
  assert.equal(
    findExistingCloudPlaylistId(existing, "spotify_7m28QleWQtDVWWJ0t9QzRJ", "Chill Vibes"),
    null
  );
});

test("getNonTargetSeededPlaylistIdsToRemove only removes seeded IDs on non-8130595547 accounts", () => {
  const playlists = [
    { id: "spotify_7m28qlewqtdvwwj0t9qzrj" },
    { id: "spotify_3iakqbndvmvmxj5ppeoryy" },
    { id: "spotify_liked_12052026" },
    { id: "user-custom-playlist-1" },
  ];

  assert.deepEqual(getNonTargetSeededPlaylistIdsToRemove(playlists, true), []);
  assert.deepEqual(getNonTargetSeededPlaylistIdsToRemove(playlists, false), [
    "spotify_7m28qlewqtdvwwj0t9qzrj",
    "spotify_3iakqbndvmvmxj5ppeoryy",
    "spotify_liked_12052026",
  ]);
});

test("filterOutRemovedTracks excludes explicitly removed tracks on re-sync", () => {
  const tracks = [
    { id: "yt1", title: "Song 1" },
    { id: "yt2", title: "Song 2" },
    { id: "yt3", title: "Song 3" },
  ];
  const removed = new Set(["yt2"]);
  assert.deepEqual(filterOutRemovedTracks(tracks, removed), [
    { id: "yt1", title: "Song 1" },
    { id: "yt3", title: "Song 3" },
  ]);
});
