import asyncio
import hashlib
import hmac
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

os.environ.setdefault("PULSE_API_SECRET", "test-secret")

from fastapi.testclient import TestClient

import main


def _sign(video_id: str, mode: str, exp: int) -> str:
    payload = f"{video_id}:{mode}:{exp}".encode("utf-8")
    return hmac.new(
        os.environ["PULSE_API_SECRET"].encode("utf-8"), payload, hashlib.sha256
    ).hexdigest()


class PulseBackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_cache_dir = main.CACHE_DIR
        main.CACHE_DIR = Path(self.tmp_dir.name)
        main.resolved_url_cache = main.TTLCache(ttl_seconds=main.RESOLVED_URL_TTL_SECONDS)
        main._resolve_locks.clear()
        self.client = TestClient(main.app)
        self.headers = {"x-pulse-secret": os.environ["PULSE_API_SECRET"]}

    def tearDown(self) -> None:
        main.CACHE_DIR = self.orig_cache_dir
        self.tmp_dir.cleanup()

    def test_hmac_signed_url_valid_and_expired(self) -> None:
        expired_exp = int(time.time()) - 60
        expired_sig = _sign("dQw4w9WgXcQ", "stream", expired_exp)
        res_expired = self.client.get(
            f"/api/audio/dQw4w9WgXcQ?mode=stream&exp={expired_exp}&sig={expired_sig}"
        )
        self.assertEqual(res_expired.status_code, 401)

        bad_exp = int(time.time()) + 300
        res_bad_sig = self.client.get(
            f"/api/audio/dQw4w9WgXcQ?mode=stream&exp={bad_exp}&sig=deadbeef"
        )
        self.assertEqual(res_bad_sig.status_code, 401)

        # Valid signature succeeds
        cached_file = main._cache_path("dQw4w9WgXcQ")
        cached_file.write_bytes(b"M4A_DATA" * 2000)  # > 10 KB
        valid_exp = int(time.time()) + 300
        valid_sig = _sign("dQw4w9WgXcQ", "stream", valid_exp)
        res_ok = self.client.get(
            f"/api/audio/dQw4w9WgXcQ?mode=stream&exp={valid_exp}&sig={valid_sig}"
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.headers.get("x-pulse-mode"), "stream")
        self.assertEqual(res_ok.headers.get("x-pulse-source"), "cache")

    def test_in_memory_cache_and_request_coalescing(self) -> None:
        extract_calls = 0

        async def slow_extract(video_id: str):
            nonlocal extract_calls
            extract_calls += 1
            await asyncio.sleep(0.05)
            return {
                "video_id": video_id,
                "url": "https://cdn.example.com/audio.m4a",
                "http_headers": {},
                "content_type": "audio/mp4",
                "ext": "m4a",
                "source": "yt-dlp",
            }

        async def run_concurrent():
            with patch("main._extract_stream_fast", side_effect=slow_extract):
                return await asyncio.gather(
                    main._resolve_video_url("coalesce123"),
                    main._resolve_video_url("coalesce123"),
                )

        (info1, _), (info2, ms2) = asyncio.run(run_concurrent())
        self.assertEqual(extract_calls, 1)
        self.assertEqual(info1["url"], "https://cdn.example.com/audio.m4a")
        self.assertEqual(info2["url"], "https://cdn.example.com/audio.m4a")
        self.assertEqual(ms2, 0)

    def test_mode_download_atomic_cache_and_cors_expose_headers(self) -> None:
        payload = b"FAKE_M4A_BYTES" * 1000  # > 10 KB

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

        with patch(
            "main._resolve_video_url",
            side_effect=RuntimeError("force ytdlp fallback"),
        ), patch("main.yt_dlp.YoutubeDL", FakeYDL):
            exp = int(time.time()) + 300
            sig = _sign("abcDEF12345", "download", exp)
            res = self.client.get(
                f"/api/audio/abcDEF12345?mode=download&exp={exp}&sig={sig}",
                headers={"Origin": "https://pulse-music.vercel.app"},
            )

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, payload)
        self.assertEqual(res.headers.get("content-length"), str(len(payload)))
        self.assertEqual(res.headers.get("content-type"), "audio/mp4")
        self.assertEqual(res.headers.get("x-pulse-mode"), "download")
        expose = res.headers.get("access-control-expose-headers", "")
        self.assertIn("Content-Length", expose)
        self.assertIn("X-Pulse-Resolve-Ms", expose)
        cached = main.CACHE_DIR / "abcDEF12345.m4a"
        self.assertTrue(cached.exists())
        self.assertEqual(cached.read_bytes(), payload)

    def test_503_includes_diagnostic_attempts(self) -> None:
        class FailingYDL:
            def __init__(self, opts):
                pass

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def extract_info(self, url, download=False):
                raise RuntimeError("Sign in to confirm you're not a bot")

        with patch("main.yt_dlp.YoutubeDL", FailingYDL), patch.object(
            main.fallback_pool,
            "get_candidates",
            return_value=[],
        ):
            res = self.client.get(
                "/api/audio/botBlocked1?mode=stream",
                headers=self.headers,
            )

        self.assertEqual(res.status_code, 503)
        body = res.json()
        self.assertIn("detail", body)
        self.assertIn("attempts", body)
        self.assertIsInstance(body["attempts"], list)
        self.assertGreaterEqual(len(body["attempts"]), 3)


if __name__ == "__main__":
    unittest.main()
