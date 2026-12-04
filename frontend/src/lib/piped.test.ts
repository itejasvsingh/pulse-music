import assert from "node:assert/strict";
import test from "node:test";
import { selectBestPipedAudioStream } from "./piped.ts";
import { getYouTubeStream } from "./music-providers.ts";

test("selectBestPipedAudioStream picks highest-bitrate audio/mp4 and ignores webm", () => {
  const url = selectBestPipedAudioStream([
    { url: "https://example.com/audio.webm", mimeType: "audio/webm", bitrate: 160000 },
    { url: "https://example.com/low.m4a", mimeType: "audio/mp4; codecs=\"mp4a.40.2\"", bitrate: 64000 },
    { url: "https://example.com/high.m4a", mimeType: "audio/mp4; codecs=\"mp4a.40.2\"", bitrate: 128000 },
  ]);
  assert.equal(url, "https://example.com/high.m4a");
});

test("selectBestPipedAudioStream throws when no audio/mp4 stream exists", () => {
  assert.throws(
    () =>
      selectBestPipedAudioStream([
        { url: "https://example.com/audio.webm", mimeType: "audio/webm", bitrate: 160000 },
      ]),
    /No iOS-compatible audio\/mp4 stream found/
  );
  assert.throws(
    () => selectBestPipedAudioStream([]),
    /No iOS-compatible audio\/mp4 stream found/
  );
});

test("getYouTubeStream fallback order: backend -> Piped -> throw", async () => {
  const origFetch = globalThis.fetch;
  const origBackend = process.env.YTDLP_BACKEND_URL;

  try {
    // 1. Backend set and healthy -> returns proxy-audio to backend
    process.env.YTDLP_BACKEND_URL = "https://yt-backend.example.com";
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.startsWith("https://yt-backend.example.com/api/stream/")) {
        return new Response(JSON.stringify({ url: "https://example.com/stream" }), {
          status: 200,
        });
      }
      return new Response(null, { status: 500 });
    };
    const backendUrl = await getYouTubeStream("abc12345678");
    assert.equal(
      backendUrl,
      "/api/proxy-audio?url=https%3A%2F%2Fyt-backend.example.com%2Fapi%2Faudio%2Fabc12345678"
    );

    // 2. Backend set but fails -> falls through to Piped audio/mp4
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.startsWith("https://yt-backend.example.com")) {
        return new Response(null, { status: 502 });
      }
      return new Response(
        JSON.stringify({
          audioStreams: [
            { url: "https://piped.example/128.m4a", mimeType: "audio/mp4", bitrate: 128000 },
          ],
        }),
        { status: 200 }
      );
    };
    const pipedUrl = await getYouTubeStream("abc12345678");
    assert.equal(pipedUrl, "https://piped.example/128.m4a");

    // 3. No backend & Piped fails -> throws so stream route runs Saavn fallback
    delete process.env.YTDLP_BACKEND_URL;
    globalThis.fetch = async () => new Response(null, { status: 502 });
    await assert.rejects(() => getYouTubeStream("abc12345678"));
  } finally {
    globalThis.fetch = origFetch;
    if (origBackend !== undefined) {
      process.env.YTDLP_BACKEND_URL = origBackend;
    } else {
      delete process.env.YTDLP_BACKEND_URL;
    }
  }
});
