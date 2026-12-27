import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRapidApiSearchCache,
  extractYouTubeUrlId,
  getSaavnStream,
  searchSaavn,
  searchYouTube,
  searchYouTubeMusicRapidAPI,
  getYouTubeRelated,
} from "./music-providers.ts";
import { mapYtMusicItem, ytMusic } from "./ytmusic-client.ts";

// Keep tests off the network: direct YouTube Music is down unless a test stubs it.
ytMusic.search = async () => {
  throw new Error("offline in tests");
};
ytMusic.related = async () => {
  throw new Error("offline in tests");
};

function restoreEnv(key: string, prev: string | undefined): void {
  if (prev === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = prev;
  }
}

test("searchSaavn exposes transient primary rate limits to the migration retry loop", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];

  try {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.includes("jiosaavn.com")) {
        return new Response(null, { status: 429 });
      }
      if (url.includes("saavn.sumit.co")) {
        return new Response(
          JSON.stringify({ data: { results: [] } }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected Saavn request: ${url}`);
    };

    await assert.rejects(
      () => searchSaavn("rate limited query", 6, { reportTransientFailures: true }),
      /temporarily unavailable/
    );
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getSaavnStream rewrites official Saavn media URLs to the AAC CDN", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];

  try {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.includes("song.getDetails")) {
        return new Response(
          JSON.stringify({
            "saavn-track-id": {
              encrypted_media_url: "encrypted-media-url",
              "320kbps": "true",
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("song.generateAuthToken")) {
        return new Response(
          JSON.stringify({
            auth_url: "https://web.saavncdn.com/audio/track.m4a",
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected Saavn request: ${url}`);
    };

    const streamUrl = await getSaavnStream("saavn-track-id", "320kbps");

    assert.equal(
      streamUrl,
      "https://aac.saavncdn.com/audio/track.m4a"
    );
    assert.equal(requests.length, 2);
    assert.match(requests[1], /bitrate=320/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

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

test("searchYouTube prefers free Piped first and falls back to RapidAPI3 only when Piped fails or returns empty", async () => {
  const origFetch = globalThis.fetch;
  const origHost = process.env.RAPIDAPI3_HOST;
  const origKey = process.env.RAPIDAPI3_KEY;

  clearRapidApiSearchCache();

  try {
    // 1. Piped succeeds -> RapidAPI is NOT called
    process.env.RAPIDAPI3_HOST = "youtube-music-api3.p.rapidapi.com";
    process.env.RAPIDAPI3_KEY = "test-rapidapi3-key";
    let pipedCalled = false;
    let rapidCalled = false;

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
              url: "/watch?v=xyz98765432",
              title: "Primary Song One",
              uploaderName: "Piped Artist",
              duration: 200,
            },
            {
              url: "/watch?v=abc98765432",
              title: "Primary Song Two",
              uploaderName: "Piped Artist 2",
              duration: 210,
            },
            {
              url: "/watch?v=def98765432",
              title: "Primary Song Three",
              uploaderName: "Piped Artist 3",
              duration: 190,
            },
          ],
        }),
        { status: 200 }
      );
    };

    const primaryResult = await searchYouTube("primary song");
    assert.equal(pipedCalled, true);
    assert.equal(rapidCalled, false);
    assert.equal(primaryResult.length, 3);
    assert.equal(primaryResult[0].id, "xyz98765432");
    assert.equal(primaryResult[0].source, "youtube");

    // 2. Piped fails -> falls back to RapidAPI
    clearRapidApiSearchCache();
    pipedCalled = false;
    rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(
          JSON.stringify({
            results: [
              {
                videoId: "abc12345678",
                title: "Rapid Fallback Song",
                artist: "Rapid Artist",
                duration_seconds: 180,
              },
            ],
          }),
          { status: 200 }
        );
      }
      pipedCalled = true;
      return new Response(null, { status: 500 });
    };

    const fallbackOnError = await searchYouTube("piped fail query");
    assert.equal(pipedCalled, true);
    assert.equal(rapidCalled, true);
    assert.equal(fallbackOnError.length, 1);
    assert.equal(fallbackOnError[0].id, "abc12345678");

    // 3. Piped returns empty -> falls back to RapidAPI
    clearRapidApiSearchCache();
    pipedCalled = false;
    rapidCalled = false;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("youtube-music-api3.p.rapidapi.com")) {
        rapidCalled = true;
        return new Response(
          JSON.stringify({
            results: [
              {
                videoId: "def12345678",
                title: "Rapid Empty Fallback",
                artist: "Rapid Artist",
                duration_seconds: 190,
              },
            ],
          }),
          { status: 200 }
        );
      }
      pipedCalled = true;
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const fallbackOnEmpty = await searchYouTube("piped empty query");
    assert.equal(pipedCalled, true);
    assert.equal(rapidCalled, true);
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
    assert.deepEqual(new Set(pipedFilters), new Set(["music_songs", "videos"]));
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

test("extractYouTubeUrlId accepts direct video IDs and supported YouTube URLs", () => {
  assert.equal(extractYouTubeUrlId("Ullam123456"), "Ullam123456");
  assert.equal(
    extractYouTubeUrlId("https://www.youtube.com/watch?v=Ullam123456&t=20"),
    "Ullam123456"
  );
  assert.equal(extractYouTubeUrlId("not-a-video-id"), null);
});

test("YouTube Music results are used directly, without touching Piped", async (t) => {
  const track = mapYtMusicItem({
    id: "J7p4bzqLvCw",
    title: "Blinding Lights",
    artists: [{ name: "The Weeknd" }],
    album: { name: "After Hours" },
    duration: { seconds: 202 },
    thumbnail: {
      contents: [
        { url: "https://img/small", width: 60 },
        { url: "https://img/large", width: 120 },
      ],
    },
  });
  assert.deepEqual(track, {
    id: "J7p4bzqLvCw",
    source: "youtube",
    title: "Blinding Lights",
    artist: "The Weeknd",
    album: "After Hours",
    image: "https://img/large",
    duration: 202,
  });
  assert.equal(mapYtMusicItem({ id: "UC-channel-id" }), null);
  assert.equal(
    mapYtMusicItem({
      id: "J7p4bzqLvCw",
      flex_columns: [{}, { title: { text: "A.R. Rahman • Album • 5:58" } }],
    })?.artist,
    "A.R. Rahman"
  );

  t.mock.method(ytMusic, "search", async () => [track, track, track]);
  t.mock.method(ytMusic, "related", async () => [track]);
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Piped must not be called");
  });
  assert.equal((await searchYouTube("blinding lights")).length, 3);
  assert.deepEqual(await getYouTubeRelated("4NRXx6U8ABQ"), [track]);
});
