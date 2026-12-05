import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRapidApiCache,
  resolveViaRapidApi,
} from "./yt-downloader-api.ts";

test("resolveViaRapidApi caches resolved URL for 25m and avoids duplicate fetches", async () => {
  clearRapidApiCache();
  process.env.RAPIDAPI_KEY = "test-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  let fetchCount = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({
        link: "https://cdn.example.com/song.mp3",
        status: "ok",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("dQw4w9WgXcQ");
    const second = await resolveViaRapidApi("dQw4w9WgXcQ");
    assert.equal(fetchCount, 1);
    assert.equal(first?.url, "https://cdn.example.com/song.mp3");
    assert.equal(second?.url, "https://cdn.example.com/song.mp3");
    assert.equal(first?.mimeType, "audio/mpeg");
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    delete process.env.RAPIDAPI_KEY;
    delete process.env.RAPIDAPI_YT_HOST;
    delete process.env.RAPIDAPI_YT_ENDPOINT;
    delete process.env.RAPIDAPI_YT_PARAM;
  }
});
