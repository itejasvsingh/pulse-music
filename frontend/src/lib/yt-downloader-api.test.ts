import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRapidApiCache,
  clearRapidApiCooldowns,
  resolveViaRapidApi,
} from "./yt-downloader-api.ts";

function resetRapidApiEnv() {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("RAPIDAPI_")) {
      delete process.env[key];
    }
  }
}

test("resolveViaRapidApi caches resolved URL for 25m and avoids duplicate fetches", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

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
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api is prioritized over youtube-mp36 and selects highest-bitrate audio", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  // Intentionally configure youtube-mp36 first and youtube-download-info-api second
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          adaptiveFormats: [
            {
              url: "https://cdn.example.com/video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1"',
              bitrate: 2500000,
              hasAudio: false,
            },
            {
              url: "https://cdn.example.com/audio-128.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128000,
            },
            {
              url: "https://cdn.example.com/audio-256.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 256000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("hqVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/audio-256.m4a");
    assert.equal(first?.mimeType, "audio/mp4");
    assert.deepEqual(seenHosts, ["youtube-download-info-api.p.rapidapi.com"]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api 429 falls back to youtube-mp36 and respects cooldown", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("fbVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);

    const second = await resolveViaRapidApi("fbVideo2222");
    assert.equal(second?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("progress_url finished without download_url falls through to youtube-mp36", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/ajax/download.php";
  process.env.RAPIDAPI_YT_PARAM = "url";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_2_PARAM = "id";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          id: "job999",
          progress_url:
            "https://youtube-api-progress-copy-development.up.railway.app/progress?id=job999",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (parsed.host === "youtube-api-progress-copy-development.up.railway.app") {
      return new Response(
        JSON.stringify({ success: 1, progress: 1000, text: "Finished" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-after-poll.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await resolveViaRapidApi("pollErr1111");
    assert.equal(res?.url, "https://cdn.example.com/mp36-after-poll.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-api-progress-copy-development.up.railway.app",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("a stalled progress_url aborts promptly and falls back to youtube-mp36", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_PARAM = "url";
  process.env.RAPIDAPI_YT_2_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_2_PARAM = "id";

  let progressSignal: AbortSignal | undefined;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const host = new URL(String(input)).host;
    if (host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          progress_url:
            "https://youtube-api-progress-copy-development.up.railway.app/progress?id=slow",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (host === "youtube-api-progress-copy-development.up.railway.app") {
      progressSignal = init?.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        progressSignal?.addEventListener(
          "abort",
          () => reject(progressSignal?.reason),
          { once: true }
        );
      });
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const result = await resolveViaRapidApi("slowjob1111", { mode: "stream" });
    assert.equal(progressSignal?.aborted, true);
    assert.equal(result?.url, "https://cdn.example.com/fallback.mp3");
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api is prioritized over youtube-mp36 and selects highest-bitrate audio", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  // Intentionally configure youtube-mp36 first and youtube-download-info-api second
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          adaptiveFormats: [
            {
              url: "https://cdn.example.com/video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1"',
              bitrate: 2500000,
              hasAudio: false,
            },
            {
              url: "https://cdn.example.com/audio-128.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128000,
            },
            {
              url: "https://cdn.example.com/audio-256.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 256000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("hqVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/audio-256.m4a");
    assert.equal(first?.mimeType, "audio/mp4");
    assert.deepEqual(seenHosts, ["youtube-download-info-api.p.rapidapi.com"]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api 429 falls back to youtube-mp36 and respects cooldown", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("fbVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);

    const second = await resolveViaRapidApi("fbVideo2222");
    assert.equal(second?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("progress_url finished without download_url falls through to youtube-mp36", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/ajax/download.php";
  process.env.RAPIDAPI_YT_PARAM = "url";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_2_PARAM = "id";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          id: "job999",
          progress_url:
            "https://youtube-api-progress-copy-development.up.railway.app/progress?id=job999",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (parsed.host === "youtube-api-progress-copy-development.up.railway.app") {
      return new Response(
        JSON.stringify({ success: 1, progress: 1000, text: "Finished" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-after-poll.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await resolveViaRapidApi("pollErr1111");
    assert.equal(res?.url, "https://cdn.example.com/mp36-after-poll.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-api-progress-copy-development.up.railway.app",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("Provider 1 429 fails over to Provider 2 and honors cooldown on next call", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "primary.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "backup.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/download";
  process.env.RAPIDAPI_YT_2_PARAM = "url";
  process.env.RAPIDAPI_YT_2_EXTRA = "format=mp3&quality=192";

  const seenHosts: string[] = [];
  const seenUrls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    seenUrls.push(parsed.toString());
    if (parsed.host === "primary.rapidapi.com") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({
        download_url: "https://cdn.backup.example.com/audio.mp3",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("trackA11111");
    assert.equal(first?.url, "https://cdn.backup.example.com/audio.mp3");
    assert.deepEqual(seenHosts, ["primary.rapidapi.com", "backup.rapidapi.com"]);
    assert.ok(seenUrls[1].includes("format=mp3"));
    assert.ok(seenUrls[1].includes("quality=192"));

    // Next call for a different video should skip primary.rapidapi.com due to 429 cooldown
    const second = await resolveViaRapidApi("trackB22222");
    assert.equal(second?.url, "https://cdn.backup.example.com/audio.mp3");
    assert.deepEqual(seenHosts, [
      "primary.rapidapi.com",
      "backup.rapidapi.com",
      "backup.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api is prioritized over youtube-mp36 and selects highest-bitrate audio", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  // Intentionally configure youtube-mp36 first and youtube-download-info-api second
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          adaptiveFormats: [
            {
              url: "https://cdn.example.com/video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1"',
              bitrate: 2500000,
              hasAudio: false,
            },
            {
              url: "https://cdn.example.com/audio-128.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128000,
            },
            {
              url: "https://cdn.example.com/audio-256.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 256000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("hqVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/audio-256.m4a");
    assert.equal(first?.mimeType, "audio/mp4");
    assert.deepEqual(seenHosts, ["youtube-download-info-api.p.rapidapi.com"]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api 429 falls back to youtube-mp36 and respects cooldown", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("fbVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);

    const second = await resolveViaRapidApi("fbVideo2222");
    assert.equal(second?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("progress_url finished without download_url falls through to youtube-mp36", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/ajax/download.php";
  process.env.RAPIDAPI_YT_PARAM = "url";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_2_PARAM = "id";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          id: "job999",
          progress_url:
            "https://youtube-api-progress-copy-development.up.railway.app/progress?id=job999",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (parsed.host === "youtube-api-progress-copy-development.up.railway.app") {
      return new Response(
        JSON.stringify({ success: 1, progress: 1000, text: "Finished" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-after-poll.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await resolveViaRapidApi("pollErr1111");
    assert.equal(res?.url, "https://cdn.example.com/mp36-after-poll.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-api-progress-copy-development.up.railway.app",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("progress_url polling waits through progress < 1000 and resolves download_url", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "test-key";
  process.env.RAPIDAPI_YT_HOST = "async-loader.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/ajax/download.php";
  process.env.RAPIDAPI_YT_PARAM = "url";
  process.env.RAPIDAPI_YT_EXTRA = '{"format":"mp3"}';

  let pollCount = 0;
  let pollHadRapidApiHeader = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => {
    const urlStr = String(input);
    if (urlStr.startsWith("https://async-loader.rapidapi.com/")) {
      return new Response(
        JSON.stringify({
          success: true,
          progress_url: "https://progress.cdn-example.com/status/job123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    pollCount += 1;
    const headers = new Headers(init?.headers);
    if (headers.has("x-rapidapi-key")) {
      pollHadRapidApiHeader = true;
    }

    if (pollCount === 1) {
      return new Response(
        JSON.stringify({ success: 0, progress: 450, text: "Converting..." }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: 1,
        progress: 1000,
        text: "Finished",
        download_url: "https://media.cdn-example.com/file/abc",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await resolveViaRapidApi("asyncVid123");
    assert.equal(pollCount, 2);
    assert.equal(pollHadRapidApiHeader, false);
    assert.equal(res?.url, "https://media.cdn-example.com/file/abc");
    assert.equal(res?.mimeType, "audio/mpeg");
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api is prioritized over youtube-mp36 and selects highest-bitrate audio", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  // Intentionally configure youtube-mp36 first and youtube-download-info-api second
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          adaptiveFormats: [
            {
              url: "https://cdn.example.com/video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1"',
              bitrate: 2500000,
              hasAudio: false,
            },
            {
              url: "https://cdn.example.com/audio-128.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128000,
            },
            {
              url: "https://cdn.example.com/audio-256.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 256000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("hqVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/audio-256.m4a");
    assert.equal(first?.mimeType, "audio/mp4");
    assert.deepEqual(seenHosts, ["youtube-download-info-api.p.rapidapi.com"]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("youtube-download-info-api 429 falls back to youtube-mp36 and respects cooldown", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_PARAM = "id";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/info";
  process.env.RAPIDAPI_YT_2_PARAM = "url";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-fallback.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const first = await resolveViaRapidApi("fbVideo1111");
    assert.equal(first?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);

    const second = await resolveViaRapidApi("fbVideo2222");
    assert.equal(second?.url, "https://cdn.example.com/mp36-fallback.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});

test("progress_url finished without download_url falls through to youtube-mp36", async () => {
  clearRapidApiCache();
  clearRapidApiCooldowns();
  resetRapidApiEnv();

  process.env.RAPIDAPI_KEY = "shared-key";
  process.env.RAPIDAPI_YT_HOST = "youtube-download-info-api.p.rapidapi.com";
  process.env.RAPIDAPI_YT_ENDPOINT = "/ajax/download.php";
  process.env.RAPIDAPI_YT_PARAM = "url";

  process.env.RAPIDAPI_YT_2_HOST = "youtube-mp36.p.rapidapi.com";
  process.env.RAPIDAPI_YT_2_ENDPOINT = "/dl";
  process.env.RAPIDAPI_YT_2_PARAM = "id";

  const seenHosts: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const parsed = new URL(String(input));
    seenHosts.push(parsed.host);
    if (parsed.host === "youtube-download-info-api.p.rapidapi.com") {
      return new Response(
        JSON.stringify({
          id: "job999",
          progress_url:
            "https://youtube-api-progress-copy-development.up.railway.app/progress?id=job999",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (parsed.host === "youtube-api-progress-copy-development.up.railway.app") {
      return new Response(
        JSON.stringify({ success: 1, progress: 1000, text: "Finished" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ link: "https://cdn.example.com/mp36-after-poll.mp3" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await resolveViaRapidApi("pollErr1111");
    assert.equal(res?.url, "https://cdn.example.com/mp36-after-poll.mp3");
    assert.deepEqual(seenHosts, [
      "youtube-download-info-api.p.rapidapi.com",
      "youtube-api-progress-copy-development.up.railway.app",
      "youtube-mp36.p.rapidapi.com",
    ]);
  } finally {
    globalThis.fetch = origFetch;
    clearRapidApiCache();
    clearRapidApiCooldowns();
    resetRapidApiEnv();
  }
});
