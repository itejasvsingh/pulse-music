import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedRelayTarget } from "./relay-allowlist.ts";

test("isAllowedRelayTarget allows specific progress host, CDNs, and backend /api/audio/", () => {
  assert.equal(
    isAllowedRelayTarget(
      new URL("https://youtube-api-progress-copy-development.up.railway.app/dl/abc")
    ),
    true
  );
  assert.equal(
    isAllowedRelayTarget(
      new URL("https://my-backend.example.com/api/audio/abc"),
      "https://my-backend.example.com"
    ),
    true
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://aac.saavncdn.com/123/song.mp4")),
    true
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://rr1---sn-abc.googlevideo.com/videoplayback")),
    true
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://omicron.123tokyo.xyz/get.php?n=Husn")),
    true
  );
});

test("isAllowedRelayTarget rejects wildcard up.railway.app, userinfo tricks, non-HTTPS, private IPs, and unknown hosts", () => {
  assert.equal(
    isAllowedRelayTarget(new URL("https://my-audio-worker.up.railway.app/file.m4a")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(
      new URL("https://my-backend.example.com@evil.up.railway.app/api/audio/abc"),
      "https://my-backend.example.com"
    ),
    false
  );
  assert.equal(
    isAllowedRelayTarget(
      new URL("http://youtube-api-progress-copy-development.up.railway.app/dl/abc")
    ),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://127.0.0.1/audio.mp3")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://169.254.169.254/latest/meta-data")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://192.168.1.10/audio.mp3")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://evil.example.com/audio.mp3")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://cdn.cobalt.tools/audio.mp3")),
    false
  );
  assert.equal(
    isAllowedRelayTarget(new URL("https://dl.oceansaver.in/audio.mp3")),
    false
  );
});
