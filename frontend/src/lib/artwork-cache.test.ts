import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchArtworkBlobWithFallback,
  getCachedOfflineArtworkObjectUrl,
  revokeOfflineArtworkUrl,
  setCachedOfflineArtworkObjectUrl,
} from "./artwork-cache.ts";

test("fetchArtworkBlobWithFallback falls back to /api/music/image-proxy on direct CORS/network failure", async () => {
  const seenUrls: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.startsWith("https://i.ytimg.com/")) {
      throw new TypeError("CORS failure");
    }
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });
  }) as typeof fetch;

  const result = await fetchArtworkBlobWithFallback(
    "https://i.ytimg.com/vi/abc123/hqdefault.jpg",
    undefined,
    fakeFetch
  );

  assert.ok(result);
  assert.equal(result.mimeType, "image/jpeg");
  assert.equal(result.blob.size, 4);
  assert.equal(seenUrls.length, 2);
  assert.ok(seenUrls[1].startsWith("/api/music/image-proxy?url="));
});

test("fetchArtworkBlobWithFallback returns null when both direct and proxy fail", async () => {
  const failingFetch = (async () => {
    throw new Error("offline");
  }) as typeof fetch;

  const result = await fetchArtworkBlobWithFallback(
    "https://i.ytimg.com/vi/abc123/hqdefault.jpg",
    undefined,
    failingFetch
  );
  assert.equal(result, null);
});

test("setCachedOfflineArtworkObjectUrl caches object URL and revokeOfflineArtworkUrl cleans up", () => {
  let createCount = 0;
  const revoked: string[] = [];
  const fakeCreate = () => `blob:test/${++createCount}`;
  const fakeRevoke = (url: string) => {
    revoked.push(url);
  };

  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
  const u1 = setCachedOfflineArtworkObjectUrl("track-art-1", blob, fakeCreate);
  const u2 = setCachedOfflineArtworkObjectUrl("track-art-1", blob, fakeCreate);

  assert.equal(u1, "blob:test/1");
  assert.equal(u2, "blob:test/1");
  assert.equal(createCount, 1);
  assert.equal(getCachedOfflineArtworkObjectUrl("track-art-1"), "blob:test/1");

  revokeOfflineArtworkUrl("track-art-1", fakeRevoke);
  assert.deepEqual(revoked, ["blob:test/1"]);
  assert.equal(getCachedOfflineArtworkObjectUrl("track-art-1"), undefined);
});
