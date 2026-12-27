import asyncio
import hashlib
import hmac
import os
import tempfile
import time
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

os.environ.setdefault("PULSE_API_SECRET", "test-secret")

from fastapi.testclient import TestClient
import httpx

import main
import phone_auth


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

        cached_file = main._cache_path("dQw4w9WgXcQ")
        cached_file.write_bytes(b"M4A_DATA" * 2000)
        valid_exp = int(time.time()) + 300
        valid_sig = _sign("dQw4w9WgXcQ", "stream", valid_exp)
        res_ok = self.client.get(
            f"/api/audio/dQw4w9WgXcQ?mode=stream&exp={valid_exp}&sig={valid_sig}"
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.headers.get("x-pulse-mode"), "stream")
        self.assertEqual(res_ok.headers.get("x-pulse-source"), "cache")

    def test_sequential_single_client_fallback_and_timeout(self) -> None:
        called_clients = []

        def fake_extract(video_id: str, player_client: str, use_pot: bool):
            called_clients.append((player_client, use_pot))
            if player_client == "visionos":
                raise asyncio.TimeoutError("slow visionos")
            if player_client == "android_vr":
                raise RuntimeError("android_vr blocked")
            return {
                "video_id": video_id,
                "url": "https://cdn.example.com/mweb.m4a",
                "http_headers": {"User-Agent": "TestUA/1.0"},
                "content_type": "audio/mp4",
                "content_length": 123456,
                "ext": "m4a",
                "source": "yt-dlp:mweb",
            }

        with patch("main._extract_ytdlp_sync", side_effect=fake_extract):
            info, attempts = asyncio.run(main._extract_stream_fast("seqTest123"))

        self.assertEqual(
            called_clients,
            [("visionos", False), ("android_vr", False), ("mweb", True)],
        )
        self.assertEqual(info["source"], "yt-dlp:mweb")
        self.assertEqual(len(attempts), 3)
        self.assertFalse(attempts[0]["ok"])
        self.assertFalse(attempts[1]["ok"])
        self.assertTrue(attempts[2]["ok"])

    def test_upstream_http_headers_forwarded_on_mode_stream(self) -> None:
        captured_headers = {}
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

        mock_client = MagicMock()

        def fake_build_request(method, url, headers=None):
            captured_headers.update(headers or {})
            return MagicMock()

        mock_client.build_request.side_effect = fake_build_request
        mock_client.send = AsyncMock(return_value=fake_upstream)

        main.resolved_url_cache.set(
            "hdrFwd123",
            {
                "video_id": "hdrFwd123",
                "url": "https://rr1.googlevideo.com/videoplayback",
                "http_headers": {
                    "User-Agent": "CustomYTAgent/2.0",
                    "Origin": "https://www.youtube.com",
                    "Referer": "https://www.youtube.com/",
                },
                "content_type": "audio/mp4",
                "ext": "m4a",
                "source": "yt-dlp:android_vr",
            },
        )

        with patch("main.get_http_client", return_value=mock_client):
            res = self.client.get(
                "/api/audio/hdrFwd123?mode=stream",
                headers={**self.headers, "Range": "bytes=0-3"},
            )

        self.assertEqual(res.status_code, 206)
        self.assertEqual(captured_headers.get("User-Agent"), "CustomYTAgent/2.0")
        self.assertEqual(captured_headers.get("Origin"), "https://www.youtube.com")
        self.assertEqual(captured_headers.get("Range"), "bytes=0-3")

    def _stream_through_fake_upstream(self, vid, payload, range_header, expire_at=None):
        """Serve payload from a fake CDN that rejects ranges over RANGE_CHUNK_BYTES."""
        seen = []
        expired = {"old": False}

        def build_request(method, url, headers=None):
            return (url, (headers or {}).get("Range"))

        async def send(req, **_kwargs):
            url, rng = req
            seen.append(rng)
            start, end = (int(x) for x in rng.removeprefix("bytes=").split("-"))
            if start == expire_at and url.endswith("/old"):
                expired["old"] = True
            resp = MagicMock()
            resp.aclose = AsyncMock()
            too_big = end - start + 1 > main.RANGE_CHUNK_BYTES
            if too_big or (expired["old"] and url.endswith("/old")):
                resp.status_code, resp.headers, body = 403, {}, b""
            else:
                body = payload[start : end + 1]
                resp.status_code = 206
                resp.headers = {
                    "content-type": "audio/mp4",
                    "content-length": str(len(body)),
                    "content-range": f"bytes {start}-{start + len(body) - 1}/{len(payload)}",
                }

            async def iter_bytes(chunk_size=65536):
                for i in range(0, len(body), chunk_size):
                    yield body[i : i + chunk_size]

            resp.aiter_bytes = iter_bytes
            return resp

        client = MagicMock()
        client.build_request.side_effect = build_request
        client.send = send
        info = {"http_headers": {}, "content_type": "audio/mp4", "source": "yt-dlp:visionos"}
        main.resolved_url_cache.set(vid, {**info, "url": "https://cdn/old"})
        with patch("main.get_http_client", return_value=client), patch(
            "main._extract_stream_fast",
            new=AsyncMock(return_value=({**info, "url": "https://cdn/new"}, [])),
        ):
            headers = dict(self.headers)
            if range_header:
                headers["Range"] = range_header
            res = self.client.get(f"/api/audio/{vid}?mode=stream", headers=headers)
        return res, seen

    def test_stream_splits_open_ended_range_into_chunks(self) -> None:
        size = main.RANGE_CHUNK_BYTES * 2 + 777
        payload = bytes(i % 251 for i in range(size))

        res, seen = self._stream_through_fake_upstream("chunkOpen1", payload, "bytes=0-")
        self.assertEqual(res.status_code, 206)
        self.assertEqual(res.headers["content-range"], f"bytes 0-{size - 1}/{size}")
        self.assertEqual(res.headers["content-length"], str(size))
        self.assertEqual(res.content, payload)
        self.assertEqual(len(seen), 3)

        res, _ = self._stream_through_fake_upstream("chunkNone1", payload, None)
        self.assertEqual(res.status_code, 200)
        self.assertNotIn("content-range", res.headers)
        self.assertEqual(res.content, payload)

        res, _ = self._stream_through_fake_upstream("chunkSeek1", payload, "bytes=500-")
        self.assertEqual(res.headers["content-range"], f"bytes 500-{size - 1}/{size}")
        self.assertEqual(res.content, payload[500:])

    def test_stream_resumes_when_url_expires_mid_track(self) -> None:
        chunk = main.RANGE_CHUNK_BYTES
        payload = bytes(i % 251 for i in range(chunk * 2 + 9))
        res, _ = self._stream_through_fake_upstream(
            "chunkExp1", payload, "bytes=0-", expire_at=chunk
        )
        self.assertEqual(res.status_code, 206)
        self.assertEqual(res.content, payload)

    def test_mode_download_chunked_range_and_atomic_cache(self) -> None:
        chunk_size = main.RANGE_CHUNK_BYTES
        total_size = chunk_size + 5000  # forces 2 Range requests
        full_payload = b"A" * chunk_size + b"B" * 5000
        seen_ranges = []

        mock_client = MagicMock()

        @asynccontextmanager
        async def fake_stream(method, url, headers=None):
            range_hdr = (headers or {}).get("Range", "")
            seen_ranges.append(range_hdr)
            start_end = range_hdr.replace("bytes=", "").split("-")
            start = int(start_end[0])
            end = int(start_end[1])
            slice_bytes = full_payload[start : end + 1]

            resp = MagicMock()
            resp.status_code = 206
            resp.headers = {"content-type": "audio/mp4"}
            resp.raise_for_status = MagicMock()

            async def iter_bytes(chunk_size: int = 65536):
                yield slice_bytes

            resp.aiter_bytes = iter_bytes
            yield resp

        mock_client.stream = fake_stream

        main.resolved_url_cache.set(
            "chunked123",
            {
                "video_id": "chunked123",
                "url": "https://rr1.googlevideo.com/videoplayback",
                "http_headers": {"User-Agent": "TestUA"},
                "content_type": "audio/mp4",
                "content_length": total_size,
                "ext": "m4a",
                "source": "yt-dlp:android_vr",
            },
        )

        with patch("main.get_http_client", return_value=mock_client):
            exp = int(time.time()) + 300
            sig = _sign("chunked123", "download", exp)
            res = self.client.get(
                f"/api/audio/chunked123?mode=download&exp={exp}&sig={sig}"
            )

        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(seen_ranges), 2)
        self.assertEqual(seen_ranges[0], f"bytes=0-{chunk_size - 1}")
        self.assertEqual(seen_ranges[1], f"bytes={chunk_size}-{total_size - 1}")
        self.assertEqual(res.headers.get("content-length"), str(total_size))
        self.assertEqual(len(res.content), total_size)
        self.assertTrue((main.CACHE_DIR / "chunked123.m4a").exists())

    def test_debug_resolve_returns_per_tier_timings_and_attempts(self) -> None:
        mock_info = {
            "video_id": "dbg123456",
            "url": "https://cdn.example.com/audio.m4a",
            "http_headers": {},
            "content_type": "audio/mp4",
            "content_length": 54321,
            "ext": "m4a",
            "source": "yt-dlp:tv_simply",
        }
        mock_attempts = [
            {"tier": "android_vr", "ms": 120, "ok": False, "error": "HTTP 403"},
            {"tier": "tv_simply", "ms": 240, "ok": True, "error": None},
        ]

        with patch(
            "main._extract_stream_fast",
            return_value=(mock_info, mock_attempts),
        ):
            res = self.client.get(
                "/api/debug/resolve/dbg123456",
                headers=self.headers,
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["source"], "yt-dlp:tv_simply")
        self.assertEqual(body["contentType"], "audio/mp4")
        self.assertEqual(body["contentLength"], 54321)
        self.assertIsInstance(body["rssMb"], float)
        self.assertEqual(body["attempts"], mock_attempts)

    def test_relay_valid_hmac_and_cors_headers(self) -> None:
        target_url = "https://cdn.example.com/track.mp3"
        exp = int(time.time()) + 300
        sig = hmac.new(
            os.environ["PULSE_API_SECRET"].encode("utf-8"),
            f"relay:{target_url}:{exp}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        seen_user_agents = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_user_agents.append(request.headers.get("user-agent", ""))
            return httpx.Response(
                200,
                content=b"MP3BYTES",
                headers={
                    "content-type": "application/octet-stream",
                    "content-length": "8",
                    "accept-ranges": "bytes",
                },
            )

        real_client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            follow_redirects=True,
        )

        with patch(
            "main.socket.getaddrinfo",
            return_value=[(2, 1, 6, "", ("93.184.216.34", 0))],
        ), patch("main.get_http_client", return_value=real_client):
            res = self.client.get(
                "/api/relay",
                params={"url": target_url, "exp": exp, "sig": sig},
                headers={"Origin": "https://pulse-music.vercel.app"},
            )
            asyncio.run(real_client.aclose())

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, b"MP3BYTES")
        self.assertEqual(res.headers.get("content-type"), "audio/mpeg")
        self.assertEqual(res.headers.get("x-pulse-source"), "rapidapi-relay")
        self.assertEqual(len(seen_user_agents), 1)
        self.assertIn("iPhone", seen_user_agents[0])
        self.assertNotIn("python-httpx", seen_user_agents[0].lower())
        expose = res.headers.get("access-control-expose-headers", "")
        self.assertIn("Content-Length", expose)
        self.assertIn("X-Pulse-Source", expose)

    def test_relay_retries_on_502_and_succeeds(self) -> None:
        target_url = "https://cdn.example.com/retry.mp3"
        exp = int(time.time()) + 300
        sig = hmac.new(
            os.environ["PULSE_API_SECRET"].encode("utf-8"),
            f"relay:{target_url}:{exp}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        attempts = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                return httpx.Response(502, text="<html>Bad Gateway</html>")
            return httpx.Response(
                200,
                content=b"OK_AUDIO",
                headers={"content-type": "audio/mpeg", "content-length": "8"},
            )

        real_client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            follow_redirects=True,
        )

        with patch(
            "main.socket.getaddrinfo",
            return_value=[(2, 1, 6, "", ("93.184.216.34", 0))],
        ), patch("main.get_http_client", return_value=real_client), patch(
            "main.asyncio.sleep", new_callable=AsyncMock
        ):
            res = self.client.get(
                "/api/relay",
                params={"url": target_url, "exp": exp, "sig": sig},
            )
            asyncio.run(real_client.aclose())

        self.assertEqual(attempts, 2)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, b"OK_AUDIO")

    def test_relay_includes_hostname_when_all_502_retries_fail(self) -> None:
        target_url = "https://worker123.cdn-example.net/song.mp3"
        exp = int(time.time()) + 300
        sig = hmac.new(
            os.environ["PULSE_API_SECRET"].encode("utf-8"),
            f"relay:{target_url}:{exp}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        attempts = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal attempts
            attempts += 1
            return httpx.Response(502, text="<html><body>Cloudflare Bad Gateway</body></html>")

        real_client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            follow_redirects=True,
        )

        with patch(
            "main.socket.getaddrinfo",
            return_value=[(2, 1, 6, "", ("93.184.216.34", 0))],
        ), patch("main.get_http_client", return_value=real_client), patch(
            "main.asyncio.sleep", new_callable=AsyncMock
        ):
            res = self.client.get(
                "/api/relay",
                params={"url": target_url, "exp": exp, "sig": sig},
            )
            asyncio.run(real_client.aclose())

        self.assertEqual(attempts, 3)
        self.assertEqual(res.status_code, 502)
        detail = res.json()["detail"]
        self.assertIn("worker123.cdn-example.net", detail)
        self.assertIn("HTTP 502", detail)
        self.assertIn("Cloudflare Bad Gateway", detail)

    def test_relay_rejects_invalid_and_expired_signatures(self) -> None:
        target_url = "https://cdn.example.com/track.mp3"
        expired_exp = int(time.time()) - 30
        expired_sig = hmac.new(
            os.environ["PULSE_API_SECRET"].encode("utf-8"),
            f"relay:{target_url}:{expired_exp}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        res_exp = self.client.get(
            "/api/relay",
            params={"url": target_url, "exp": expired_exp, "sig": expired_sig},
        )
        self.assertEqual(res_exp.status_code, 401)

        res_bad = self.client.get(
            "/api/relay",
            params={"url": target_url, "exp": int(time.time()) + 300, "sig": "0" * 64},
        )
        self.assertEqual(res_bad.status_code, 401)

    def test_relay_rejects_ssrf_private_and_metadata_ips(self) -> None:
        for bad_url in (
            "http://cdn.example.com/track.mp3",
            "https://127.0.0.1/secret",
            "https://169.254.169.254/latest/meta-data",
            "https://10.0.0.5/internal.mp3",
        ):
            exp = int(time.time()) + 300
            sig = hmac.new(
                os.environ["PULSE_API_SECRET"].encode("utf-8"),
                f"relay:{bad_url}:{exp}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            res = self.client.get(
                "/api/relay",
                params={"url": bad_url, "exp": exp, "sig": sig},
            )
            self.assertEqual(res.status_code, 400, f"Expected 400 for {bad_url}")

    def test_phone_pin_hashing_and_weak_pin_rejection(self) -> None:
        hashed = phone_auth.hash_pin("8492")
        self.assertTrue(hashed.startswith("$2"))
        self.assertTrue(phone_auth.verify_pin("8492", hashed))
        self.assertFalse(phone_auth.verify_pin("9999", hashed))

        with self.assertRaises(main.HTTPException) as ctx:
            phone_auth.validate_pin("1234", check_strength=True)
        self.assertEqual(ctx.exception.status_code, 400)

    def test_phone_pin_lockout_after_five_failed_attempts(self) -> None:
        store = {}
        pin_hash = phone_auth.hash_pin("7391")
        doc_id, uid = phone_auth.phone_doc_id_and_uid("+919876543210")
        store[doc_id] = {
            "phoneNumber": "+919876543210",
            "pinHash": pin_hash,
            "uid": uid,
            "failedAttempts": 0,
            "lockedUntil": 0,
        }

        class FakeSnap:
            def __init__(self, key):
                self.exists = key in store
                self._key = key

            def to_dict(self):
                return dict(store[self._key])

        class FakeDocRef:
            def __init__(self, key):
                self._key = key

            def get(self):
                return FakeSnap(self._key)

            def update(self, fields):
                store[self._key].update(fields)

        class FakeDB:
            def collection(self, name):
                return self

            def document(self, key):
                return FakeDocRef(key)

        fake_auth = MagicMock()
        fake_auth.create_custom_token.return_value = b"custom-jwt-token"

        with patch("phone_auth._get_firebase_clients", return_value=(fake_auth, FakeDB())):
            for i in range(4):
                res = self.client.post(
                    "/api/auth/phone/login",
                    json={"phoneNumber": "+919876543210", "pin": "0000"},
                    headers=self.headers,
                )
                self.assertEqual(res.status_code, 401, f"attempt {i + 1}")

            # 5th wrong attempt triggers 15-minute lockout (429)
            res5 = self.client.post(
                "/api/auth/phone/login",
                json={"phoneNumber": "+919876543210", "pin": "0000"},
                headers=self.headers,
            )
            self.assertEqual(res5.status_code, 429)
            self.assertEqual(res5.json()["code"], "LOCKED_OUT")

            # Even the correct PIN is blocked during lockout
            res_locked = self.client.post(
                "/api/auth/phone/login",
                json={"phoneNumber": "+919876543210", "pin": "7391"},
                headers=self.headers,
            )
            self.assertEqual(res_locked.status_code, 429)

    def test_pin_email_phone_linking_and_password_interchange(self) -> None:
        collections: dict = {}

        class FakeSnap:
            def __init__(self, col_name: str, key: str):
                self._col = collections.setdefault(col_name, {})
                self._key = key
                self.exists = key in self._col

            def to_dict(self):
                return dict(self._col[self._key])

        class FakeDocRef:
            def __init__(self, col_name: str, key: str):
                self._col_name = col_name
                self._col = collections.setdefault(col_name, {})
                self._key = key

            def get(self):
                return FakeSnap(self._col_name, self._key)

            def set(self, data):
                self._col[self._key] = dict(data)

            def update(self, fields):
                self._col[self._key].update(fields)

        class FakeCol:
            def __init__(self, name: str):
                self._name = name

            def document(self, key: str):
                return FakeDocRef(self._name, key)

        class FakeDB:
            def collection(self, name: str):
                return FakeCol(name)

        class FakeUserRecord:
            def __init__(self, uid: str, email=None, phone_number=None):
                self.uid = uid
                self.email = email
                self.phone_number = phone_number

        users_by_uid: dict = {}
        fake_auth = MagicMock()
        fake_auth.create_custom_token.side_effect = lambda uid: f"tok:{uid}".encode("utf-8")

        def fake_get_user(uid):
            if uid not in users_by_uid:
                raise KeyError(uid)
            return users_by_uid[uid]

        def fake_create_user(**kwargs):
            rec = FakeUserRecord(
                uid=kwargs["uid"],
                email=kwargs.get("email"),
                phone_number=kwargs.get("phone_number"),
            )
            users_by_uid[rec.uid] = rec
            return rec

        def fake_update_user(uid, **kwargs):
            rec = users_by_uid[uid]
            if "email" in kwargs:
                rec.email = kwargs["email"]
            if "phone_number" in kwargs:
                rec.phone_number = kwargs["phone_number"]
            return rec

        def fake_get_by_email(email):
            for rec in users_by_uid.values():
                if rec.email == email:
                    return rec
            raise KeyError(email)

        def fake_get_by_phone(phone):
            for rec in users_by_uid.values():
                if rec.phone_number == phone:
                    return rec
            raise KeyError(phone)

        fake_auth.get_user.side_effect = fake_get_user
        fake_auth.create_user.side_effect = fake_create_user
        fake_auth.update_user.side_effect = fake_update_user
        fake_auth.get_user_by_email.side_effect = fake_get_by_email
        fake_auth.get_user_by_phone_number.side_effect = fake_get_by_phone

        fake_db = FakeDB()
        with patch("phone_auth._get_firebase_clients", return_value=(fake_auth, fake_db)):
            # 1. Signup with email + PIN only (no password)
            res_signup = self.client.post(
                "/api/auth/pin/signup",
                json={"email": "User@Example.com", "pin": "7391"},
                headers=self.headers,
            )
            self.assertEqual(res_signup.status_code, 200)
            uid = res_signup.json()["uid"]
            self.assertEqual(res_signup.json()["email"], "user@example.com")

            # 2. Login with email + PIN
            res_login_email = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "7391"},
                headers=self.headers,
            )
            self.assertEqual(res_login_email.status_code, 200)
            self.assertEqual(res_login_email.json()["uid"], uid)

            # 3. Link mobile number + add a password while signed in
            fake_auth.verify_id_token.return_value = {"uid": uid}
            res_link = self.client.post(
                "/api/auth/pin/link",
                json={"phoneNumber": "+919876543210", "password": "secret-pass-99"},
                headers={**self.headers, "Authorization": "Bearer fake-id-token"},
            )
            self.assertEqual(res_link.status_code, 200)
            self.assertEqual(res_link.json()["phoneNumber"], "+919876543210")
            self.assertTrue(res_link.json()["hasPin"])
            self.assertTrue(res_link.json()["hasPassword"])

            # 4. Login with mobile + PIN AND mobile + password -> same uid
            res_phone_pin = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "+919876543210", "pin": "7391"},
                headers=self.headers,
            )
            self.assertEqual(res_phone_pin.status_code, 200)
            self.assertEqual(res_phone_pin.json()["uid"], uid)

            res_phone_pass = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "+919876543210", "password": "secret-pass-99"},
                headers=self.headers,
            )
            self.assertEqual(res_phone_pass.status_code, 200)
            self.assertEqual(res_phone_pass.json()["uid"], uid)

            # 5. Switch/update PIN -> old PIN fails, new PIN succeeds
            res_repin = self.client.post(
                "/api/auth/pin/link",
                json={"pin": "8492"},
                headers={**self.headers, "Authorization": "Bearer fake-id-token"},
            )
            self.assertEqual(res_repin.status_code, 200)

            res_old_pin = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "7391"},
                headers=self.headers,
            )
            self.assertEqual(res_old_pin.status_code, 401)

            res_new_pin = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "8492"},
                headers=self.headers,
            )
            self.assertEqual(res_new_pin.status_code, 200)
            self.assertEqual(res_new_pin.json()["uid"], uid)

    def test_relay_rejects_redirects_and_disables_follow_redirects(self) -> None:
        class FakeRedirectResp:
            status_code = 302
            headers = {"location": "http://127.0.0.1/secret"}

            async def aread(self):
                return b""

            async def aclose(self):
                return None

        mock_client = MagicMock()
        mock_client.build_request.return_value = MagicMock()
        mock_client.send = AsyncMock(return_value=FakeRedirectResp())

        import hashlib
        import hmac

        url = "https://aac.saavncdn.com/test/song.mp4"
        exp = int(time.time()) + 60
        msg = f"relay:{url}:{exp}"
        sig = hmac.new(
            main.PULSE_API_SECRET.encode("utf-8"), msg.encode("utf-8"), hashlib.sha256
        ).hexdigest()

        with patch("main.get_http_client", return_value=mock_client), patch(
            "main._validate_relay_url_sync", return_value=None
        ):
            res = self.client.get(
                f"/api/relay?url={url}&exp={exp}&sig={sig}",
            )
        self.assertEqual(res.status_code, 502)
        self.assertIn("HTTP 302", res.json()["detail"])
        _, kwargs = mock_client.send.call_args
        self.assertIs(kwargs.get("follow_redirects"), False)

    def test_resolve_locks_cleaned_up_after_release(self) -> None:
        vid = "lockCleanup1"
        main.resolved_url_cache._store.pop(vid, None)
        main._resolve_locks.pop(vid, None)
        with patch(
            "main._extract_stream_fast",
            new=AsyncMock(return_value=({"url": "https://example.com/a.m4a"}, "android_vr")),
        ):
            info, _ = asyncio.run(main._resolve_video_url(vid))
        self.assertEqual(info["url"], "https://example.com/a.m4a")
        self.assertNotIn(vid, main._resolve_locks)

    def test_enforce_cache_lru_sorts_by_mtime(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_path = Path(tmpdir)
            old_file = tmp_path / "old.m4a"
            new_file = tmp_path / "new.m4a"
            old_file.write_bytes(b"a" * 60)
            new_file.write_bytes(b"b" * 60)
            now = time.time()
            os.utime(old_file, (now, now - 100))
            os.utime(new_file, (now - 500, now))

            with patch.object(main, "CACHE_DIR", tmp_path), patch.object(
                main, "CACHE_MAX_BYTES", 80
            ):
                main._enforce_cache_lru()

            self.assertFalse(old_file.exists())
            self.assertTrue(new_file.exists())

    def test_transactional_lockout_prevents_concurrent_bypass(self) -> None:
        import concurrent.futures
        import threading

        store = {}
        pin_hash = phone_auth.hash_pin("7391")
        doc_id, uid = phone_auth.phone_doc_id_and_uid("+919876543210")
        store[doc_id] = {
            "phoneNumber": "+919876543210",
            "pinHash": pin_hash,
            "uid": uid,
            "failedAttempts": 0,
            "lockedUntil": 0,
        }
        tx_lock = threading.Lock()

        class FakeSnap:
            def __init__(self, key):
                self.exists = key in store
                self._key = key

            def to_dict(self):
                return dict(store[self._key])

        class FakeTx:
            def __init__(self):
                self._id = b"fake-tx"
                self._read_only = False
                self._max_attempts = 1

            def _begin(self, retry_id=None):
                tx_lock.acquire()

            def _commit(self):
                tx_lock.release()
                return []

            def _rollback(self):
                if tx_lock.locked():
                    tx_lock.release()

            def _clean_up(self):
                if tx_lock.locked():
                    tx_lock.release()

            @property
            def in_progress(self):
                return tx_lock.locked()

            def update(self, ref, fields):
                store[ref._key].update(fields)

        class FakeDocRef:
            def __init__(self, key, client):
                self._key = key
                self._client = client

            def get(self, transaction=None):
                return FakeSnap(self._key)

            def update(self, fields):
                store[self._key].update(fields)

        class FakeDB:
            def collection(self, name):
                return self

            def document(self, key):
                return FakeDocRef(key, self)

            def transaction(self):
                return FakeTx()

        fake_db = FakeDB()
        doc_ref = fake_db.document(doc_id)

        def attempt_wrong():
            return phone_auth._verify_secret_with_lockout(
                doc_ref, dict(store[doc_id]), "0000", "pinHash", "PIN"
            )

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda _: attempt_wrong(), range(6)))

        statuses = [r[0] for r in results if r is not None]
        self.assertGreaterEqual(statuses.count(429), 2)
        self.assertEqual(store[doc_id]["failedAttempts"], 5)
        self.assertGreater(store[doc_id]["lockedUntil"], 0)

    def test_linked_email_login_mints_token_without_leaking_phone(self) -> None:
        class FakeSnap:
            def __init__(self, data):
                self.exists = data is not None
                self._data = data

            def to_dict(self):
                return dict(self._data or {})

        class FakeDocRef:
            def __init__(self, col_name, doc_id):
                self._col = col_name
                self._id = doc_id

            def get(self):
                if self._col == "emailLookups" and self._id == "user@example.com":
                    return FakeSnap({"phoneNumber": "9876543210", "uid": "u123"})
                return FakeSnap(None)

        class FakeQuery:
            def limit(self, n):
                return self

            def get(self):
                return []

        class FakeCollection:
            def __init__(self, name):
                self._name = name

            def document(self, doc_id):
                return FakeDocRef(self._name, doc_id)

            def where(self, *args):
                return FakeQuery()

        class FakeDB:
            def collection(self, name):
                return FakeCollection(name)

        fake_auth = MagicMock()
        fake_auth.create_custom_token.return_value = b"linked-custom-token"

        ok_resp = MagicMock(status_code=200)
        ok_resp.json.return_value = {"localId": "u123"}
        bad_resp = MagicMock(status_code=400)

        with patch("phone_auth._get_firebase_clients", return_value=(fake_auth, FakeDB())), patch(
            "httpx.post", return_value=ok_resp
        ) as mock_post:
            res = self.client.post(
                "/api/auth/linked-login",
                json={
                    "email": "User@Example.com",
                    "password": "1234",
                    "firebaseApiKey": "fake-key",
                },
                headers=self.headers,
            )
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json(), {"token": "linked-custom-token"})
            _, kwargs = mock_post.call_args
            self.assertEqual(kwargs["json"]["email"], "phone_9876543210@phone.pulse.app")
            self.assertEqual(kwargs["json"]["password"], "pulse_1234")

        with patch("phone_auth._get_firebase_clients", return_value=(fake_auth, FakeDB())), patch(
            "httpx.post", return_value=bad_resp
        ):
            res_bad = self.client.post(
                "/api/auth/linked-login",
                json={
                    "email": "user@example.com",
                    "password": "wrong",
                    "firebaseApiKey": "fake-key",
                },
                headers=self.headers,
            )
            self.assertEqual(res_bad.status_code, 401)
            self.assertNotIn("9876543210", res_bad.text)
            self.assertNotIn("u123", res_bad.text)


if __name__ == "__main__":
    unittest.main()
