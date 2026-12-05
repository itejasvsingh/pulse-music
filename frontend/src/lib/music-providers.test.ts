import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRapidApiSearchCache,
  extractYouTubeUrlId,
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

test("searchYouTube prefers Piped and uses RapidAPI only as a fallback", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();

  try {
    process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
    process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";
    let rapidCalled = false;
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        throw new Error("RapidAPI must not be used when Piped has results");
      }
      const filter = new URL(url).searchParams.get("filter");
      return new Response(
        JSON.stringify({
          items:
            filter === "music_songs"
              ? [
                  {
                    url: "/watch?v=abc12345678",
                    title: "Primary Song One",
                    uploaderName: "Piped Artist",
                    duration: 180,
                  },
                  {
                    url: "/watch?v=def12345678",
                    title: "Primary Song Two",
                    uploaderName: "Piped Artist",
                    duration: 190,
                  },
                  {
                    url: "/watch?v=ghi12345678",
                    title: "Primary Song Three",
                    uploaderName: "Piped Artist",
                    duration: 200,
                  },
                ]
              : [],
        }),
        { status: 200 }
      );
    };

    const pipedResult = await searchYouTube("primary song");
    assert.equal(rapidCalled, false);
    assert.equal(pipedResult.length, 3);
    assert.equal(pipedResult[0].id, "abc12345678");
    assert.equal(pipedResult[0].source, "youtube");

    const rapidResults = {
      results: [
        {
          videoId: "xyz98765432",
          title: "RapidAPI Primary Song",
          artist: "RapidAPI Artist",
          duration_seconds: 200,
        },
        {
          videoId: "uvw98765432",
          title: "Primary Song (Live)",
          artist: "Another Artist",
          duration_seconds: 210,
        },
        {
          videoId: "rst98765432",
          title: "Primary Song Acoustic",
          artist: "Third Artist",
          duration_seconds: 190,
        },
      ],
    };

    for (const pipedMode of ["failure", "empty"] as const) {
      clearRapidApiSearchCache();
      rapidCalled = false;
      globalThis.fetch = async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("youtube-music-api3.p.rapidapi.com")) {
          rapidCalled = true;
          return new Response(JSON.stringify(rapidResults), { status: 200 });
        }
        if (pipedMode === "failure") return new Response(null, { status: 503 });
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      };

      const fallbackResult = await searchYouTube(`fallback ${pipedMode} query`);
      assert.equal(rapidCalled, true);
      assert.equal(fallbackResult.length, 3);
      assert.equal(fallbackResult[0].id, "xyz98765432");
    }

    delete process.env.RAPIDAPI3_HOST;
    delete process.env.RAPIDAPI3_KEY;
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(() => searchYouTube("no env vars"));
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv("RAPIDAPI3_HOST", origHost);
    restoreEnv("RAPIDAPI3_KEY", origKey);
    clearRapidApiSearchCache();
  }
});

test("searchYouTube supplements sparse music results with standard video uploads", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();
  process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
  process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";

  const pipedFilters: string[] = [];

  try {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                videoId: "xyz98765432",
                title: "Ullam Paadum Album Version",
                artist: "Tamil Film Songs",
                duration_seconds: 200,
              },
            ],
          }),
          { status: 200 }
        );
      }

      const filter = new URL(url).searchParams.get("filter") ?? "";
      pipedFilters.push(filter);
      return new Response(
        JSON.stringify({
          items:
            filter === "videos"
              ? [
                  {
                    url: "/watch?v=Ullam123456",
                    title:
                      "Ullam Paadum- Wedding Song | 2 States | Lyrics...",
                    uploaderName: "T-Series",
                    duration: 225,
                  },
                ]
              : [],
        }),
        { status: 200 }
      );
    };

    const results = await searchYouTube("ullam paadum 2 states");
    assert.ok(pipedFilters.length > 0);
    assert.deepEqual(
      new Set(pipedFilters),
      new Set(["music_songs", "videos"])
    );
    assert.ok(
      results.some(
        (track) =>
          track.id === "Ullam123456" &&
          track.title === "Ullam Paadum- Wedding Song | 2 States | Lyrics..."
      )
    );
    assert.equal(results[0].id, "Ullam123456");
    assert.ok(results.some((track) => track.id === "xyz98765432"));
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv("RAPIDAPI3_HOST", origHost);
    restoreEnv("RAPIDAPI3_KEY", origKey);
    clearRapidApiSearchCache();
  }
});

test("sparse music search falls back to RapidAPI standard videos when Piped fails", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();
  process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
  process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";

  const rapidFilters: string[] = [];

  try {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        const type = new URL(url).searchParams.get("type") ?? "";
        rapidFilters.push(type);
        const results =
          type === "video"
            ? [
                {
                  videoId: "Ullam987654",
                  title: "Ullam Paadum Wedding Song | 2 States Lyrics",
                  artist: "T-Series",
                  duration_seconds: 225,
                },
              ]
            : [
                {
                  videoId: "xyz98765432",
                  title: "Ullam Paadum Album Version",
                  artist: "Tamil Film Songs",
                  duration_seconds: 200,
                },
              ];
        return new Response(JSON.stringify({ results }), { status: 200 });
      }

      const filter = new URL(url).searchParams.get("filter");
      return filter === "videos"
        ? new Response(null, { status: 503 })
        : new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const results = await searchYouTube("ullam paadum 2 states");
    assert.ok(rapidFilters.includes("video"));
    assert.ok(results.some((track) => track.id === "Ullam987654"));
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv("RAPIDAPI3_HOST", origHost);
    restoreEnv("RAPIDAPI3_KEY", origKey);
    clearRapidApiSearchCache();
  }
});

test("extractYouTubeUrlId accepts direct video IDs and supported YouTube URLs", () => {
  assert.equal(extractYouTubeUrlId("Ullam123456"), "Ullam123456");
  assert.equal(
    extractYouTubeUrlId("https://www.youtube.com/watch?v=Ullam123456&t=20"),
    "Ullam123456"
  );
  assert.equal(extractYouTubeUrlId("not-a-video-id"), null);
});
