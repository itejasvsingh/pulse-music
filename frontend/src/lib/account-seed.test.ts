import assert from "node:assert/strict";
import test from "node:test";
import {
  findExistingCloudPlaylistId,
  isMatchingPhoneAccount,
  normalizePlaylistKey,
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
