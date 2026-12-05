import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRapidApiSearchCache,
  searchYouTube,
  searchYouTubeMusicRapidAPI,
} from "./music-providers.ts";

function restoreEnv(key: string, prev: string | undefined): void {
  if (prev === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = prev;
  }
}

test("searchYouTubeMusicRapidAPI maps response, decodes HTML, and caches query", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();
  process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
  process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";

  let fetchCalls = 0;
  let seenHost = "";
  let seenKey = "";

  try {
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls += 1;
      const url = String(input);
      assert.ok(url.startsWith("https://youtube-music-api3.p.rapidapi.com/search?"));
      const headers = new Headers(init?.headers);
      seenHost = headers.get("x-rapidapi-host") ?? "";
      seenKey = headers.get("x-rapidapi-key") ?? "";

      return new Response(
        JSON.stringify({
          results: [
            {
              videoId: "dQw4w9WgXcQ",
              title: "Never Gonna Give &amp; Take",
              artists: [{ name: "Rick &amp; Astley" }],
              album: { name: "Whenever You &quot;Need&quot; Somebody" },
              thumbnails: [
                { url: "https://example.com/small.jpg" },
                { url: "https://example.com/large.jpg" },
              ],
              duration: "3:33",
            },
          ],
        }),
        { status: 200 }
      );
    };

    const first = await searchYouTubeMusicRapidAPI("never gonna give");
    assert.equal(fetchCalls, 1);
    assert.equal(seenHost, "youtube-music-api3.p.rapidapi.com");
    assert.equal(seenKey, "test-rapidapi3-key");
    assert.deepEqual(first, [
      {
        id: "dQw4w9WgXcQ",
        source: "youtube",
        title: "Never Gonna Give & Take",
        artist: "Rick & Astley",
        album: 'Whenever You "Need" Somebody',
        image: "https://example.com/large.jpg",
        duration: 213,
      },
    ]);

    const second = await searchYouTubeMusicRapidAPI("  NEVER GONNA GIVE ");
    assert.equal(fetchCalls, 1);
    assert.deepEqual(second, first);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv("RAPIDAPI3_HOST", origHost);
    restoreEnv("RAPIDAPI3_KEY", origKey);
    clearRapidApiSearchCache();
  }
});

test("searchYouTube only falls back to RapidAPI when Piped fails or returns empty and env vars are set", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();

  try {
    // 1. Piped succeeds -> RapidAPI is NOT called even when configured
    process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
    process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";
    let rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              url: "/watch?v=abc12345678",
              title: "Piped Song",
              uploaderName: "Piped Artist",
              duration: 180,
            },
          ],
        }),
        { status: 200 }
      );
    };

    const pipedResult = await searchYouTube("piped song");
    assert.equal(rapidCalled, false);
    assert.equal(pipedResult.length, 1);
    assert.equal(pipedResult[0].id, "abc12345678");

    // 2. Piped fails and RapidAPI is configured -> falls back to RapidAPI
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(
          JSON.stringify({
            results: [
              {
                videoId: "xyz98765432",
                title: "Fallback Song",
                artist: "Fallback Artist",
                duration_seconds: 200,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 503 });
    };

    const fallbackResult = await searchYouTube("fallback query");
    assert.equal(rapidCalled, true);
    assert.equal(fallbackResult.length, 1);
    assert.equal(fallbackResult[0].id, "xyz98765432");
    assert.equal(fallbackResult[0].source, "youtube");

    // 3. Piped returns empty and RapidAPI throws -> returns [] cleanly
    clearRapidApiSearchCache();
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        return new Response(null, { status: 500 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const emptyOnError = await searchYouTube("failing fallback");
    assert.deepEqual(emptyOnError, []);

    // 4. Env vars unset -> skips RapidAPI and preserves Piped error behavior
    delete process.env.RAPIDAPI3_HOST;
    delete process.env.RAPIDAPI3_KEY;
    rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
      }
      return new Response(null, { status: 503 });
    };

    await assert.rejects(() => searchYouTube("no env vars"));
    assert.equal(rapidCalled, false);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv("RAPIDAPI3_HOST", origHost);
    restoreEnv("RAPIDAPI3_KEY", origKey);
    clearRapidApiSearchCache();
  }
});
