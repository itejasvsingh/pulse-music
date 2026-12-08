import assert from "node:assert/strict";
import test from "node:test";
import { fetchSaavnAudioWithFallback, selectStreamUrls } from "./saavn-stream.ts";

test("selectStreamUrls prefers directUrl for saavn and keeps relay as fallback", () => {
  const result = selectStreamUrls("saavn", {
    url: "/api/music/relay?url=encoded",
    directUrl: "https://aac.saavncdn.com/song.mp4",
    source: "saavn",
  });
  assert.deepEqual(result, {
    primaryUrl: "https://aac.saavncdn.com/song.mp4",
    fallbackUrl: "/api/music/relay?url=encoded",
  });
});

test("selectStreamUrls keeps relay primary for youtube and directUrl as fallback", () => {
  const result = selectStreamUrls("youtube", {
    url: "/api/music/relay?url=encoded",
    directUrl: "https://rr1.googlevideo.com/videoplayback",
    source: "youtube",
  });
  assert.deepEqual(result, {
    primaryUrl: "/api/music/relay?url=encoded",
    fallbackUrl: "https://rr1.googlevideo.com/videoplayback",
  });
});

test("Saavn audio download uses the relay response when it is valid", async () => {
  const requested: string[] = [];
  const response = await fetchSaavnAudioWithFallback(
    "/api/music/relay?url=encoded",
    "https://aac.saavncdn.com/audio.mp4",
    async (input) => {
      requested.push(String(input));
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "audio/mp4" },
      });
    }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(requested, ["/api/music/relay?url=encoded"]);
});

test("Saavn audio download retries the direct CDN URL after a failed relay", async () => {
  const requested: string[] = [];
  const response = await fetchSaavnAudioWithFallback(
    "/api/music/relay?url=encoded",
    "https://aac.saavncdn.com/audio.mp4",
    async (input) => {
      requested.push(String(input));
      if (requested.length === 1) {
        return new Response("relay unavailable", { status: 502 });
      }
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "audio/mp4" },
      });
    }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(requested, [
    "/api/music/relay?url=encoded",
    "https://aac.saavncdn.com/audio.mp4",
  ]);
});

test("Saavn audio download reports when relay and direct fallback both fail", async () => {
  await assert.rejects(
    fetchSaavnAudioWithFallback(
      "/api/music/relay?url=encoded",
      "https://aac.saavncdn.com/audio.mp4",
      async () => new Response(null, { status: 503 })
    ),
    /Saavn audio unavailable: Saavn relay: HTTP 503; Saavn fallback: HTTP 503/
  );
});
