import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

os.environ.setdefault("PULSE_API_SECRET", "test-secret")

from fastapi.testclient import TestClient

import main


class PulseBackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_cache_dir = main.CACHE_DIR
        main.CACHE_DIR = Path(self.tmp_dir.name)
        main.stream_cache = main.TTLCache(ttl_seconds=1800)
        self.client = TestClient(main.app)
        self.headers = {"x-pulse-secret": os.environ["PULSE_API_SECRET"]}

    def tearDown(self) -> None:
        main.CACHE_DIR = self.orig_cache_dir
        self.tmp_dir.cleanup()

    def test_health_pot_provider_ready_true_and_false(self) -> None:
        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = {"version": "2.0.2"}

        mock_client_ok = AsyncMock()
        mock_client_ok.get = AsyncMock(return_value=ok_resp)
        mock_client_ok.__aenter__ = AsyncMock(return_value=mock_client_ok)
        mock_client_ok.__aexit__ = AsyncMock(return_value=None)

        with patch("main.httpx.AsyncClient", return_value=mock_client_ok):
            res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertTrue(body["cookieless"])
        self.assertTrue(body["potProviderReady"])
        self.assertEqual(body["potServerVersion"], "2.0.2")

        mock_client_fail = AsyncMock()
        mock_client_fail.get = AsyncMock(side_effect=OSError("connection refused"))
        mock_client_fail.__aenter__ = AsyncMock(return_value=mock_client_fail)
        mock_client_fail.__aexit__ = AsyncMock(return_value=None)

        with patch("main.httpx.AsyncClient", return_value=mock_client_fail):
            res_down = self.client.get("/health")
        self.assertEqual(res_down.status_code, 200)
        body_down = res_down.json()
        self.assertFalse(body_down["potProviderReady"])
        self.assertIsNone(body_down["potServerVersion"])

    def test_mode_stream_proxies_range_without_full_download(self) -> None:
        fake_upstream = MagicMock()
        fake_upstream.status_code = 206
        fake_upstream.headers = {
            "accept-ranges": "bytes",
            "content-type": "audio/mp4",
            "content-length": "4",
            "content-range": "bytes 0-3/100",
        }

        async def fake_iter_bytes(chunk_size: int = 65536):
            yield b"M4A!"

        fake_upstream.aiter_bytes = fake_iter_bytes
        fake_upstream.aclose = AsyncMock()

        mock_async_client = MagicMock()
        mock_async_client.build_request.return_value = MagicMock()
        mock_async_client.send = AsyncMock(return_value=fake_upstream)
        mock_async_client.aclose = AsyncMock()

        extracted = {
            "video_id": "dQw4w9WgXcQ",
            "url": "https://cdn.example.com/audio.m4a",
            "http_headers": {},
            "title": "Test",
            "artist": "Artist",
            "thumbnail": "",
            "duration": "3:33",
            "ext": "m4a",
            "source": "yt-dlp",
        }

        with patch("main._extract_stream_sync", return_value=extracted), patch(
            "main.httpx.AsyncClient", return_value=mock_async_client
        ):
            res = self.client.get(
                "/api/audio/dQw4w9WgXcQ?mode=stream",
                headers={**self.headers, "Range": "bytes=0-3"},
            )

        self.assertEqual(res.status_code, 206)
        self.assertEqual(res.content, b"M4A!")
        self.assertEqual(res.headers.get("content-range"), "bytes 0-3/100")
        self.assertEqual(res.headers.get("x-pulse-mode"), "stream")
        self.assertEqual(res.headers.get("x-pulse-source"), "yt-dlp")
        # Should not write to disk cache in mode=stream
        self.assertFalse((main.CACHE_DIR / "dQw4w9WgXcQ.m4a").exists())

    def test_mode_download_atomic_cache_and_content_length(self) -> None:
        payload = b"FAKE_M4A_BYTES" * 16

        class FakeYDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def download(self, urls):
                outtmpl = self.opts["outtmpl"]
                target = Path(outtmpl.replace("%(ext)s", "m4a"))
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(payload)

        with patch("main.yt_dlp.YoutubeDL", FakeYDL):
            res = self.client.get(
                "/api/audio/abcDEF12345?mode=download",
                headers=self.headers,
            )

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, payload)
        self.assertEqual(res.headers.get("content-length"), str(len(payload)))
        self.assertEqual(res.headers.get("content-type"), "audio/mp4")
        self.assertEqual(res.headers.get("x-pulse-mode"), "download")
        self.assertEqual(res.headers.get("x-pulse-source"), "yt-dlp")
        cached = main.CACHE_DIR / "abcDEF12345.m4a"
        self.assertTrue(cached.exists())
        self.assertEqual(cached.read_bytes(), payload)

    def test_fallback_to_invidious_piped_when_ytdlp_bot_blocked(self) -> None:
        class BotBlockedYDL:
            def __init__(self, opts):
                pass

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def extract_info(self, url, download=False):
                raise RuntimeError("Sign in to confirm you're not a bot")

        invidious_resp = MagicMock()
        invidious_resp.status_code = 200
        invidious_resp.json.return_value = {
            "title": "Fallback Song",
            "author": "Fallback Artist",
            "lengthSeconds": 180,
            "adaptiveFormats": [
                {"type": "audio/webm; codecs=\"opus\"", "bitrate": "160000", "url": "https://cdn.example/opus"},
                {"type": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": "128000", "url": "https://cdn.example/low.m4a"},
                {"type": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": "256000", "url": "https://cdn.example/best.m4a"},
            ],
        }

        mock_sync_client = MagicMock()
        mock_sync_client.get.return_value = invidious_resp
        mock_sync_client.__enter__ = MagicMock(return_value=mock_sync_client)
        mock_sync_client.__exit__ = MagicMock(return_value=False)

        with patch("main.yt_dlp.YoutubeDL", BotBlockedYDL), patch.object(
            main.fallback_pool,
            "get_candidates",
            return_value=[("invidious", "https://inv.example.com")],
        ), patch("main.httpx.Client", return_value=mock_sync_client):
            info = main._extract_stream_sync("xyz98765432")

        self.assertEqual(info["source"], "invidious")
        self.assertEqual(info["url"], "https://cdn.example/best.m4a")


if __name__ == "__main__":
    unittest.main()
