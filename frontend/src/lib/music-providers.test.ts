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

test("searchYouTube tries RapidAPI first when configured, falling back to Piped only on failure/empty", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();

  try {
    // 1. RapidAPI configured and succeeds -> Piped is NOT called
    process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
    process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";
    let pipedCalled = false;
    let rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(
          JSON.stringify({
            results: [
              {
                videoId: "xyz98765432",
                title: "RapidAPI Primary Song",
                artist: "RapidAPI Artist",
                duration_seconds: 200,
              },
            ],
          }),
          { status: 200 }
        );
      }
      pipedCalled = true;
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const primaryResult = await searchYouTube("primary song");
    assert.equal(rapidCalled, true);
    assert.equal(pipedCalled, false);
    assert.equal(primaryResult.length, 1);
    assert.equal(primaryResult[0].id, "xyz98765432");
    assert.equal(primaryResult[0].source, "youtube");

    // 2. RapidAPI fails -> falls back to Piped
    clearRapidApiSearchCache();
    pipedCalled = false;
    rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(null, { status: 500 });
      }
      pipedCalled = true;
      return new Response(
        JSON.stringify({
          items: [
            {
              url: "/watch?v=abc12345678",
              title: "Piped Fallback Song",
              uploaderName: "Piped Artist",
              duration: 180,
            },
          ],
        }),
        { status: 200 }
      );
    };

    const fallbackOnError = await searchYouTube("rapid fail query");
    assert.equal(rapidCalled, true);
    assert.equal(pipedCalled, true);
    assert.equal(fallbackOnError.length, 1);
    assert.equal(fallbackOnError[0].id, "abc12345678");

    // 3. RapidAPI returns empty -> falls back to Piped
    clearRapidApiSearchCache();
    pipedCalled = false;
    rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      pipedCalled = true;
      return new Response(
        JSON.stringify({
          items: [
            {
              url: "/watch?v=def12345678",
              title: "Piped Empty Fallback",
              uploaderName: "Piped Artist",
              duration: 190,
            },
          ],
        }),
        { status: 200 }
      );
    };

    const fallbackOnEmpty = await searchYouTube("rapid empty query");
    assert.equal(rapidCalled, true);
    assert.equal(pipedCalled, true);
    assert.equal(fallbackOnEmpty.length, 1);
    assert.equal(fallbackOnEmpty[0].id, "def12345678");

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
