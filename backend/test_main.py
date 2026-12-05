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

    def test_linked_email_login_returns_only_a_custom_token(self) -> None:
        class FakeIdentityResponse:
            status_code = 200

            @staticmethod
            def json():
                return {"localId": "user-123"}

        class FakeIdentityClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def post(self, _url, *, params, json):
                self.request = {"params": params, "json": json}
                return FakeIdentityResponse()

        client = FakeIdentityClient()
        with (
            patch(
                "main.get_linked_email_auth_target_sync",
                return_value={
                    "uid": "user-123",
                    "authEmail": "phone_919876543210@phone.pulse.app",
                },
            ),
            patch("main.httpx.AsyncClient", return_value=client),
            patch("main.create_custom_token_sync", return_value="custom-token"),
        ):
            response = self.client.post(
                "/api/auth/linked-email/login",
                json={
                    "email": "linked@example.com",
                    "password": "pulse_123456",
                    "apiKey": "public-firebase-api-key",
                },
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"token": "custom-token"})
        self.assertEqual(
            client.request["json"]["email"],
            "phone_919876543210@phone.pulse.app",
        )

    def test_sequential_single_client_fallback_and_timeout(self) -> None:
        called_clients = []

        def fake_extract(video_id: str, player_client: str, use_pot: bool):
            called_clients.append((player_client, use_pot))
            if player_client == "android_vr":
                raise asyncio.TimeoutError("slow android_vr")
            if player_client == "tv_simply":
                raise RuntimeError("tv_simply blocked")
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
            [("android_vr", False), ("tv_simply", False), ("mweb", True)],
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
        hashed = phone_auth.hash_pin("849217")
        self.assertTrue(hashed.startswith("$2"))
        self.assertTrue(phone_auth.verify_pin("849217", hashed))
        self.assertFalse(phone_auth.verify_pin("999999", hashed))

        with self.assertRaises(main.HTTPException) as ctx:
            phone_auth.validate_pin("1234", check_strength=True)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertEqual(
            phone_auth.validate_pin("849217", check_strength=True), "849217"
        )

    def test_failed_pin_attempts_do_not_lock_out_the_account(self) -> None:
        store = {}
        pin_hash = phone_auth.hash_pin("739128")
        doc_id, uid = phone_auth.phone_doc_id_and_uid("+919876543210")
        store[doc_id] = {
            "phoneNumber": "+919876543210",
            "pinHash": pin_hash,
            "uid": uid,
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
            for i in range(6):
                res = self.client.post(
                    "/api/auth/phone/login",
                    json={"phoneNumber": "+919876543210", "pin": "000000"},
                    headers=self.headers,
                )
                self.assertEqual(res.status_code, 401, f"attempt {i + 1}")

            # A known phone number cannot be locked out by an attacker.
            res_correct = self.client.post(
                "/api/auth/phone/login",
                json={"phoneNumber": "+919876543210", "pin": "739128"},
                headers=self.headers,
            )
            self.assertEqual(res_correct.status_code, 200)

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
                json={"email": "User@Example.com", "pin": "739128"},
                headers=self.headers,
            )
            self.assertEqual(res_signup.status_code, 200)
            uid = res_signup.json()["uid"]
            self.assertEqual(res_signup.json()["email"], "user@example.com")

            # 2. Login with email + PIN
            res_login_email = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "739128"},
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
                json={"identifier": "+919876543210", "pin": "739128"},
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
                json={"pin": "849217"},
                headers={**self.headers, "Authorization": "Bearer fake-id-token"},
            )
            self.assertEqual(res_repin.status_code, 200)

            res_old_pin = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "739128"},
                headers=self.headers,
            )
            self.assertEqual(res_old_pin.status_code, 401)

            res_new_pin = self.client.post(
                "/api/auth/pin/login",
                json={"identifier": "user@example.com", "pin": "849217"},
                headers=self.headers,
            )
            self.assertEqual(res_new_pin.status_code, 200)
            self.assertEqual(res_new_pin.json()["uid"], uid)


if __name__ == "__main__":
    unittest.main()
