import asyncio
import base64
from contextlib import asynccontextmanager
import hashlib
import hmac
import ipaddress
import json
import os
import re
import resource
import socket
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple
from urllib.parse import urlparse

import httpx
import yt_dlp
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel
from ytmusicapi import YTMusic

from phone_auth import (
    error_response as phone_error_response,
    link_pin_account_sync,
    login_linked_email_sync,
    login_phone_pin_sync,
    login_pin_sync,
    signup_phone_pin_sync,
    signup_pin_sync,
)

CACHE_DIR = Path(os.getenv("PULSE_CACHE_DIR", "/tmp/pulse_cache"))
CACHE_MAX_BYTES = 250 * 1024 * 1024  # 250 MB LRU cap
MIN_VALID_AUDIO_BYTES = 10 * 1024  # 10 KB minimum valid audio size
POT_SERVER_URL = "http://127.0.0.1:4416"
YTDLP_PROXY = os.getenv("YTDLP_PROXY", "").strip()
RESOLVED_URL_TTL_SECONDS = 20 * 60  # 20 minutes
RANGE_CHUNK_BYTES = 1024 * 1024  # 1 MB Range chunks; larger or open-ended GETs get throttled or 403

# (yt-dlp player client, use PO token, timeout seconds), tried in order.
# YouTube retires clients regularly: compare with _DEFAULT_CLIENTS in yt-dlp when playback breaks.
YTDLP_CLIENT_TIERS: List[Tuple[str, bool, float]] = [
    ("visionos", False, 10.0),
    ("android_vr", False, 8.0),
    ("mweb", True, 12.0),
]
DOWNLOAD_TOTAL_TIMEOUT_SECONDS = 35.0
FFMPEG_TIMEOUT_SECONDS = 20
LOCK_ACQUIRE_TIMEOUT_SECONDS = 15.0

INVIDIOUS_HEALTH_URL = "https://api.invidious.io/instances.json?sort_by=health"
INSTANCE_REFRESH_SECONDS = 6 * 3600
INSTANCE_COOLDOWN_SECONDS = 15 * 60
FALLBACK_RACE_TIMEOUT_SECONDS = 4.0

DEFAULT_PIPED_INSTANCES = [
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
]

SAFE_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class TTLCache:
    """Thread-safe in-memory TTL cache for extracted stream metadata."""

    def __init__(self, ttl_seconds: int = RESOLVED_URL_TTL_SECONDS) -> None:
        self._ttl = ttl_seconds
        self._store: Dict[Any, Tuple[float, Dict[str, Any]]] = {}
        self._lock = threading.Lock()

    def get(self, key: Any) -> Optional[Dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if now >= expires_at:
                del self._store[key]
                return None
            return value

    def set(self, key: Any, value: Dict[str, Any]) -> None:
        now = time.monotonic()
        expires_at = now + self._ttl
        with self._lock:
            expired_keys = [k for k, (exp, _) in self._store.items() if now >= exp]
            for k in expired_keys:
                del self._store[k]
            self._store[key] = (expires_at, {**value, "expires_at": time.time() + self._ttl})

    def delete(self, key: Any) -> None:
        with self._lock:
            self._store.pop(key, None)


resolved_url_cache = TTLCache(ttl_seconds=RESOLVED_URL_TTL_SECONDS)
_resolve_locks: Dict[str, List[Any]] = {}
_resolve_locks_guard = threading.Lock()

PULSE_API_SECRET = os.getenv("PULSE_API_SECRET", "").strip()
if not PULSE_API_SECRET:
    raise RuntimeError("PULSE_API_SECRET environment variable must be set")


def _acquire_resolve_lock_entry(video_id: str) -> List[Any]:
    with _resolve_locks_guard:
        entry = _resolve_locks.get(video_id)
        if entry is None:
            entry = [asyncio.Lock(), 0]
            _resolve_locks[video_id] = entry
        entry[1] += 1
        return entry


def _release_resolve_lock_entry(video_id: str, entry: List[Any], acquired: bool) -> None:
    if acquired:
        entry[0].release()
    with _resolve_locks_guard:
        entry[1] -= 1
        if entry[1] <= 0 and _resolve_locks.get(video_id) is entry:
            _resolve_locks.pop(video_id, None)


def _get_rss_mb() -> float:
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    kb = int(line.split()[1])
                    return round(kb / 1024.0, 2)
    except OSError:
        pass
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    divisor = (1024.0 * 1024.0) if sys.platform == "darwin" else 1024.0
    return round(rss / divisor, 2)


def verify_secret(x_pulse_secret: Optional[str] = Header(default=None)) -> None:
    if not x_pulse_secret or not hmac.compare_digest(x_pulse_secret, PULSE_API_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized")


def verify_audio_auth(
    video_id: str,
    mode: str = "stream",
    exp: Optional[int] = None,
    sig: Optional[str] = None,
    x_pulse_secret: Optional[str] = None,
) -> None:
    if x_pulse_secret and hmac.compare_digest(x_pulse_secret, PULSE_API_SECRET):
        return
    if exp is not None and sig:
        if int(time.time()) > exp:
            raise HTTPException(status_code=401, detail="Signed URL expired")
        payload = f"{video_id}:{mode}:{exp}".encode("utf-8")
        expected = hmac.new(
            PULSE_API_SECRET.encode("utf-8"), payload, hashlib.sha256
        ).hexdigest()
        if hmac.compare_digest(expected, sig.strip().lower()):
            return
        raise HTTPException(status_code=401, detail="Invalid signature")
    raise HTTPException(status_code=401, detail="Unauthorized")


_shared_http_client: Optional[httpx.AsyncClient] = None


def _create_http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(connect=5.0, read=12.0, write=12.0, pool=5.0),
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
    )


def get_http_client() -> httpx.AsyncClient:
    global _shared_http_client
    if _shared_http_client is None or _shared_http_client.is_closed:
        _shared_http_client = _create_http_client()
    return _shared_http_client


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _shared_http_client
    _shared_http_client = _create_http_client()
    try:
        yield
    finally:
        if _shared_http_client is not None and not _shared_http_client.is_closed:
            await _shared_http_client.aclose()
            _shared_http_client = None


app = FastAPI(title="Pulse YouTube Backend", version="2.3.0", lifespan=lifespan)

frontend_origin = os.getenv("PULSE_FRONTEND_ORIGIN", "*").strip() or "*"
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in frontend_origin.split(",") if o.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST", "HEAD", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "Content-Length",
        "Content-Range",
        "Accept-Ranges",
        "Content-Type",
        "X-Pulse-Source",
        "X-Pulse-Mode",
        "X-Pulse-Resolve-Ms",
    ],
)


class FallbackInstancePool:
    """Manages healthy public Invidious/Piped API instances with cooldowns."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._invidious: List[str] = []
        self._piped: List[str] = list(DEFAULT_PIPED_INSTANCES)
        self._last_refresh: float = 0.0
        self._cooldown_until: Dict[str, float] = {}
        self._load_env_overrides()

    def _load_env_overrides(self) -> None:
        inv_env = os.getenv("INVIDIOUS_INSTANCES", "").strip()
        if inv_env:
            self._invidious = [u.strip().rstrip("/") for u in inv_env.split(",") if u.strip()]
            self._last_refresh = time.monotonic()

        piped_env = os.getenv("PIPED_INSTANCES", "").strip()
        if piped_env:
            self._piped = [u.strip().rstrip("/") for u in piped_env.split(",") if u.strip()]

    def mark_failed(self, base_url: str) -> None:
        with self._lock:
            self._cooldown_until[base_url] = time.monotonic() + INSTANCE_COOLDOWN_SECONDS

    def _is_available(self, base_url: str, now: float) -> bool:
        return now >= self._cooldown_until.get(base_url, 0.0)

    def refresh_if_needed(self) -> None:
        if os.getenv("INVIDIOUS_INSTANCES", "").strip():
            return
        now = time.monotonic()
        with self._lock:
            if self._invidious and (now - self._last_refresh) < INSTANCE_REFRESH_SECONDS:
                return

        discovered: List[str] = []
        try:
            with httpx.Client(timeout=FALLBACK_RACE_TIMEOUT_SECONDS, follow_redirects=True) as client:
                resp = client.get(INVIDIOUS_HEALTH_URL)
                if resp.status_code == 200:
                    data = resp.json()
                    if isinstance(data, list):
                        for item in data:
                            if not (isinstance(item, list) and len(item) >= 2 and isinstance(item[1], dict)):
                                continue
                            meta = item[1]
                            if meta.get("type") != "https" or not meta.get("api"):
                                continue
                            uri = str(meta.get("uri") or "").strip().rstrip("/")
                            if uri.startswith("https://"):
                                discovered.append(uri)
                            if len(discovered) >= 12:
                                break
        except Exception:
            pass

        with self._lock:
            if discovered:
                self._invidious = discovered
            self._last_refresh = time.monotonic()

    def get_candidates(self) -> List[Tuple[str, str]]:
        """Return ordered (kind, base_url) pairs excluding instances in cooldown."""
        self.refresh_if_needed()
        now = time.monotonic()
        with self._lock:
            candidates: List[Tuple[str, str]] = []
            for url in self._invidious:
                if self._is_available(url, now):
                    candidates.append(("invidious", url))
            for url in self._piped:
                if self._is_available(url, now):
                    candidates.append(("piped", url))
            return candidates

    def ready_count(self) -> int:
        now = time.monotonic()
        with self._lock:
            all_urls = set(self._invidious) | set(self._piped)
            return sum(1 for u in all_urls if self._is_available(u, now))


fallback_pool = FallbackInstancePool()


class ExtractionError(RuntimeError):
    """Raised when all extraction tiers fail, carrying diagnostic attempts."""

    def __init__(self, message: str, attempts: List[Dict[str, Any]]) -> None:
        super().__init__(message)
        self.attempts = attempts


def _validate_video_id(video_id: str) -> str:
    if not SAFE_VIDEO_ID_RE.match(video_id):
        raise HTTPException(status_code=400, detail="Invalid video_id")
    return video_id


def _cache_path(video_id: str) -> Path:
    _validate_video_id(video_id)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return CACHE_DIR / f"{video_id}.m4a"


def _enforce_cache_lru(protected_path: Optional[Path] = None) -> None:
    if not CACHE_DIR.exists():
        return
    files: List[Tuple[float, int, Path]] = []
    total_size = 0
    for entry in CACHE_DIR.iterdir():
        if not entry.is_file() or entry.suffix != ".m4a":
            continue
        try:
            stat = entry.stat()
        except OSError:
            continue
        total_size += stat.st_size
        files.append((stat.st_mtime, stat.st_size, entry))

    if total_size <= CACHE_MAX_BYTES:
        return

    files.sort(key=lambda item: item[0])
    for _, size, path in files:
        if total_size <= CACHE_MAX_BYTES:
            break
        if protected_path is not None and path == protected_path:
            continue
        try:
            path.unlink()
            total_size -= size
        except OSError:
            continue


def _count_cached_tracks() -> int:
    if not CACHE_DIR.exists():
        return 0
    return sum(1 for entry in CACHE_DIR.iterdir() if entry.is_file() and entry.suffix == ".m4a")


def _format_duration(seconds: Optional[Any]) -> str:
    if seconds is None:
        return "0:00"
    if isinstance(seconds, str):
        return seconds
    try:
        total = int(float(seconds))
    except (TypeError, ValueError):
        return "0:00"
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def _pick_thumbnail(item: Dict[str, Any], video_id: str) -> str:
    thumbs = item.get("thumbnails") or []
    if isinstance(thumbs, list) and thumbs:
        best = thumbs[-1]
        if isinstance(best, dict) and best.get("url"):
            return best["url"]
    if item.get("thumbnail"):
        return str(item["thumbnail"])
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"


def _normalize_ytmusic_track(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    video_id = item.get("videoId")
    if not video_id:
        return None
    artists = item.get("artists") or []
    artist_names = [
        a.get("name", "") for a in artists if isinstance(a, dict) and a.get("name")
    ]
    artist = ", ".join(artist_names) if artist_names else "Unknown Artist"
    duration = item.get("duration") or _format_duration(item.get("duration_seconds"))
    return {
        "video_id": video_id,
        "title": item.get("title") or "Untitled",
        "artist": artist,
        "thumbnail": _pick_thumbnail(item, video_id),
        "duration": str(duration),
        "media_type": "music",
    }


def _search_music_sync(query: str) -> List[Dict[str, Any]]:
    ytmusic = YTMusic()
    raw_results = ytmusic.search(query, filter="songs", limit=18)
    tracks: List[Dict[str, Any]] = []
    for item in raw_results:
        normalized = _normalize_ytmusic_track(item)
        if normalized:
            tracks.append(normalized)
    return tracks


def _search_video_sync(query: str) -> List[Dict[str, Any]]:
    ydl_opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "source_address": "0.0.0.0",
        "socket_timeout": 8,
    }
    if YTDLP_PROXY:
        ydl_opts["proxy"] = YTDLP_PROXY
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f"ytsearch12:{query}", download=False)
    entries = (info or {}).get("entries") or []
    results: List[Dict[str, Any]] = []
    for entry in entries:
        if not entry:
            continue
        video_id = entry.get("id")
        if not video_id:
            continue
        artist = entry.get("uploader") or entry.get("channel") or "YouTube"
        duration = entry.get("duration_string") or _format_duration(entry.get("duration"))
        results.append(
            {
                "video_id": video_id,
                "title": entry.get("title") or "Untitled Video",
                "artist": artist,
                "thumbnail": _pick_thumbnail(entry, video_id),
                "duration": str(duration),
                "media_type": "video",
            }
        )
    return results


def _build_ytdlp_opts(
    player_client: str,
    use_pot: bool = False,
    download_outtmpl: Optional[str] = None,
) -> Dict[str, Any]:
    extractor_args: Dict[str, Any] = {
        "youtube": {"player_client": [player_client]},
    }
    if use_pot:
        extractor_args["youtubepot-bgutilhttp"] = {"base_url": [POT_SERVER_URL]}

    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "format": "bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio",
        "noplaylist": True,
        "source_address": "0.0.0.0",
        "socket_timeout": 6,
        "retries": 1,
        "extractor_args": extractor_args,
    }
    if YTDLP_PROXY:
        opts["proxy"] = YTDLP_PROXY
    if download_outtmpl:
        opts["skip_download"] = False
        opts["outtmpl"] = download_outtmpl
        opts["postprocessors"] = [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "m4a",
                "preferredquality": "192",
            }
        ]
    else:
        opts["skip_download"] = True
    return opts


def _extract_ytdlp_sync(
    video_id: str, player_client: str, use_pot: bool
) -> Dict[str, Any]:
    url = f"https://www.youtube.com/watch?v={video_id}"
    ydl_opts = _build_ytdlp_opts(player_client, use_pot=use_pot)
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
    stream_url = (info or {}).get("url")
    if not stream_url and (info or {}).get("requested_formats"):
        stream_url = info["requested_formats"][0].get("url")
    if not stream_url:
        raise RuntimeError("No playable audio stream URL returned")

    raw_headers = info.get("http_headers") or {}
    http_headers = {
        str(k): str(v)
        for k, v in raw_headers.items()
        if isinstance(k, str) and isinstance(v, str)
    }
    ext = str(info.get("ext") or "m4a").lower()
    content_type = "audio/mp4" if ext in ("m4a", "mp4") else f"audio/{ext}"
    content_length = info.get("filesize") or info.get("filesize_approx")
    return {
        "video_id": video_id,
        "url": stream_url,
        "http_headers": http_headers,
        "content_type": content_type,
        "content_length": int(content_length) if content_length else None,
        "title": info.get("title") or "Untitled",
        "artist": info.get("artist") or info.get("uploader") or info.get("channel") or "Unknown",
        "thumbnail": _pick_thumbnail(info, video_id),
        "duration": _format_duration(info.get("duration")),
        "ext": ext,
        "source": f"yt-dlp:{player_client}",
    }


async def _query_single_fallback(
    client: httpx.AsyncClient, kind: str, base_url: str, video_id: str
) -> Dict[str, Any]:
    try:
        if kind == "invidious":
            resp = await client.get(
                f"{base_url}/api/v1/videos/{video_id}",
                timeout=FALLBACK_RACE_TIMEOUT_SECONDS,
            )
            if resp.status_code != 200:
                fallback_pool.mark_failed(base_url)
                raise RuntimeError(f"HTTP {resp.status_code}")
            data = resp.json()
            adaptive = data.get("adaptiveFormats") or []
            m4a_streams = [
                f for f in adaptive
                if isinstance(f, dict)
                and str(f.get("type", "")).startswith("audio/mp4")
                and f.get("url")
            ]
            m4a_streams.sort(key=lambda f: int(f.get("bitrate") or 0), reverse=True)
            if not m4a_streams:
                fallback_pool.mark_failed(base_url)
                raise RuntimeError("No audio/mp4 stream")
            clen = m4a_streams[0].get("clen")
            return {
                "video_id": video_id,
                "url": m4a_streams[0]["url"],
                "http_headers": {},
                "content_type": "audio/mp4",
                "content_length": int(clen) if clen else None,
                "title": data.get("title") or "Untitled",
                "artist": data.get("author") or "Unknown",
                "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                "duration": _format_duration(data.get("lengthSeconds")),
                "ext": "m4a",
                "source": "invidious",
            }

        resp = await client.get(
            f"{base_url}/streams/{video_id}",
            timeout=FALLBACK_RACE_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            fallback_pool.mark_failed(base_url)
            raise RuntimeError(f"HTTP {resp.status_code}")
        data = resp.json()
        audio_streams = data.get("audioStreams") or []
        m4a_streams = [
            s for s in audio_streams
            if isinstance(s, dict)
            and "audio/mp4" in str(s.get("mimeType", ""))
            and s.get("url")
        ]
        m4a_streams.sort(key=lambda s: int(s.get("bitrate") or 0), reverse=True)
        if not m4a_streams:
            fallback_pool.mark_failed(base_url)
            raise RuntimeError("No audio/mp4 stream")
        clen = m4a_streams[0].get("contentLength")
        return {
            "video_id": video_id,
            "url": m4a_streams[0]["url"],
            "http_headers": {},
            "content_type": "audio/mp4",
            "content_length": int(clen) if clen else None,
            "title": data.get("title") or "Untitled",
            "artist": data.get("uploader") or "Unknown",
            "thumbnail": data.get("thumbnailUrl") or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
            "duration": _format_duration(data.get("duration")),
            "ext": "m4a",
            "source": "piped",
        }
    except Exception as exc:
        fallback_pool.mark_failed(base_url)
        raise RuntimeError(f"{kind}({base_url}): {exc}") from exc


async def _race_fallback_instances(
    video_id: str, attempts: List[Dict[str, Any]]
) -> Dict[str, Any]:
    race_start = time.perf_counter()
    candidates = await asyncio.to_thread(fallback_pool.get_candidates)
    top_candidates = candidates[:3]
    if not top_candidates:
        attempts.append(
            {
                "tier": "invidious/piped",
                "ms": int((time.perf_counter() - race_start) * 1000),
                "ok": False,
                "error": "no healthy instances available",
            }
        )
        raise ExtractionError("All YouTube extraction attempts failed", attempts)

    client = get_http_client()
    tasks = [
        asyncio.create_task(_query_single_fallback(client, kind, base_url, video_id))
        for kind, base_url in top_candidates
    ]
    pending = set(tasks)
    deadline = time.monotonic() + FALLBACK_RACE_TIMEOUT_SECONDS
    errors: List[str] = []

    try:
        while pending:
            remaining = max(0.05, deadline - time.monotonic())
            done, pending = await asyncio.wait(
                pending, timeout=remaining, return_when=asyncio.FIRST_COMPLETED
            )
            if not done:
                errors.append(f"timed out after {int(FALLBACK_RACE_TIMEOUT_SECONDS)}s")
                break
            for task in done:
                exc = task.exception()
                if exc is None:
                    result = task.result()
                    for p in pending:
                        p.cancel()
                    ms = int((time.perf_counter() - race_start) * 1000)
                    attempts.append(
                        {"tier": result["source"], "ms": ms, "ok": True, "error": None}
                    )
                    print(
                        f"[resolve:{video_id}] tier={result['source']} ms={ms} ok=True",
                        flush=True,
                    )
                    return result
                errors.append(str(exc))
    finally:
        for p in pending:
            p.cancel()

    ms = int((time.perf_counter() - race_start) * 1000)
    err_summary = "; ".join(errors) or "fallback race failed"
    attempts.append({"tier": "invidious/piped", "ms": ms, "ok": False, "error": err_summary})
    print(f"[resolve:{video_id}] tier=invidious/piped ms={ms} ok=False err={err_summary}", flush=True)
    raise ExtractionError("All YouTube extraction attempts failed", attempts)


async def _extract_stream_fast(
    video_id: str,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    attempts: List[Dict[str, Any]] = []

    for player_client, use_pot, timeout_s in YTDLP_CLIENT_TIERS:
        tier_start = time.perf_counter()
        try:
            info = await asyncio.wait_for(
                asyncio.to_thread(_extract_ytdlp_sync, video_id, player_client, use_pot),
                timeout=timeout_s,
            )
            ms = int((time.perf_counter() - tier_start) * 1000)
            attempts.append({"tier": player_client, "ms": ms, "ok": True, "error": None})
            print(f"[resolve:{video_id}] tier={player_client} ms={ms} ok=True", flush=True)
            return info, attempts
        except asyncio.TimeoutError:
            ms = int((time.perf_counter() - tier_start) * 1000)
            err = f"timed out after {int(timeout_s)}s"
            attempts.append({"tier": player_client, "ms": ms, "ok": False, "error": err})
            print(f"[resolve:{video_id}] tier={player_client} ms={ms} ok=False err={err}", flush=True)
        except Exception as exc:
            ms = int((time.perf_counter() - tier_start) * 1000)
            err = str(exc)
            attempts.append({"tier": player_client, "ms": ms, "ok": False, "error": err})
            print(f"[resolve:{video_id}] tier={player_client} ms={ms} ok=False err={err}", flush=True)

    info = await _race_fallback_instances(video_id, attempts)
    return info, attempts


async def _resolve_video_url(
    video_id: str, force_refresh: bool = False
) -> Tuple[Dict[str, Any], int]:
    if not force_refresh:
        cached = resolved_url_cache.get(video_id)
        if cached is not None:
            return cached, 0

    entry = _acquire_resolve_lock_entry(video_id)
    acquired = False
    try:
        try:
            await asyncio.wait_for(entry[0].acquire(), timeout=LOCK_ACQUIRE_TIMEOUT_SECONDS)
            acquired = True
        except asyncio.TimeoutError as exc:
            raise HTTPException(
                status_code=504,
                detail="Timed out waiting for concurrent stream resolution",
            ) from exc

        if not force_refresh:
            cached = resolved_url_cache.get(video_id)
            if cached is not None:
                return cached, 0

        start = time.perf_counter()
        info, _ = await _extract_stream_fast(video_id)
        elapsed_ms = int((time.perf_counter() - start) * 1000)
        resolved_url_cache.set(video_id, info)
        return info, elapsed_ms
    finally:
        _release_resolve_lock_entry(video_id, entry, acquired)


def _remux_to_m4a_sync(src_path: Path, dst_path: Path) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src_path),
        "-vn",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        str(dst_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=FFMPEG_TIMEOUT_SECONDS)
    if proc.returncode != 0 or not dst_path.exists() or dst_path.stat().st_size <= MIN_VALID_AUDIO_BYTES:
        raise RuntimeError(f"ffmpeg remux failed: {proc.stderr[-300:]}")


def _ytdlp_download_m4a_sync(video_id: str, target: Path) -> str:
    url = f"https://www.youtube.com/watch?v={video_id}"
    token = uuid.uuid4().hex[:8]
    tmp_stem = CACHE_DIR / f"{video_id}.tmp.{token}"
    tmp_m4a = Path(f"{tmp_stem}.m4a")
    last_err: Optional[Exception] = None

    for player_client, use_pot, _ in YTDLP_CLIENT_TIERS:
        ydl_opts = _build_ytdlp_opts(
            player_client, use_pot=use_pot, download_outtmpl=f"{tmp_stem}.%(ext)s"
        )
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([url])
            if tmp_m4a.exists() and tmp_m4a.stat().st_size > MIN_VALID_AUDIO_BYTES:
                os.replace(tmp_m4a, target)
                _enforce_cache_lru(protected_path=target)
                return f"yt-dlp:{player_client}"
        except Exception as exc:
            last_err = exc
        finally:
            for leftover in CACHE_DIR.glob(f"{video_id}.tmp.{token}*"):
                leftover.unlink(missing_ok=True)

    raise RuntimeError(f"yt-dlp download failed: {last_err}")


async def _download_direct_with_ranges(
    client: httpx.AsyncClient,
    url: str,
    base_headers: Dict[str, str],
    known_length: Optional[int],
    tmp_raw: Path,
    video_id: str,
) -> Tuple[str, int]:
    """Download in RANGE_CHUNK_BYTES chunks when Content-Length is known, else stream."""
    deadline = time.monotonic() + DOWNLOAD_TOTAL_TIMEOUT_SECONDS

    if known_length and known_length > RANGE_CHUNK_BYTES:
        offset = 0
        resp_ct = "audio/mp4"
        with open(tmp_raw, "wb") as fh:
            while offset < known_length:
                if time.monotonic() > deadline:
                    raise TimeoutError("Download exceeded 35s total cap")
                end = min(offset + RANGE_CHUNK_BYTES - 1, known_length - 1)
                headers = {**base_headers, "Range": f"bytes={offset}-{end}"}
                async with client.stream("GET", url, headers=headers) as resp:
                    if resp.status_code in (403, 410):
                        resolved_url_cache.delete(video_id)
                        raise RuntimeError(f"Upstream HTTP {resp.status_code}")
                    resp.raise_for_status()
                    resp_ct = resp.headers.get("content-type", resp_ct).lower()
                    if resp.status_code == 200 and offset == 0:
                        # Server ignored Range; stream whole response once
                        async for chunk in resp.aiter_bytes(chunk_size=65536):
                            if time.monotonic() > deadline:
                                raise TimeoutError("Download exceeded 35s total cap")
                            fh.write(chunk)
                        return resp_ct, tmp_raw.stat().st_size
                    async for chunk in resp.aiter_bytes(chunk_size=65536):
                        if time.monotonic() > deadline:
                            raise TimeoutError("Download exceeded 35s total cap")
                        fh.write(chunk)
                offset = end + 1
        return resp_ct, tmp_raw.stat().st_size

    async with client.stream("GET", url, headers=base_headers) as resp:
        if resp.status_code in (403, 410):
            resolved_url_cache.delete(video_id)
            raise RuntimeError(f"Upstream HTTP {resp.status_code}")
        resp.raise_for_status()
        resp_ct = resp.headers.get("content-type", "audio/mp4").lower()
        with open(tmp_raw, "wb") as fh:
            async for chunk in resp.aiter_bytes(chunk_size=65536):
                if time.monotonic() > deadline:
                    raise TimeoutError("Download exceeded 35s total cap")
                fh.write(chunk)
    return resp_ct, tmp_raw.stat().st_size


async def _download_m4a_to_cache(video_id: str) -> Tuple[Path, str, int]:
    target = _cache_path(video_id)
    if target.exists() and target.stat().st_size > MIN_VALID_AUDIO_BYTES:
        os.utime(target, None)
        return target, "cache", 0

    start = time.perf_counter()
    attempts: List[Dict[str, Any]] = []

    try:
        info, _ = await _resolve_video_url(video_id)
        token = uuid.uuid4().hex[:8]
        tmp_raw = CACHE_DIR / f"{video_id}.raw.{token}"
        tmp_m4a = CACHE_DIR / f"{video_id}.tmp.{token}.m4a"
        client = get_http_client()
        try:
            resp_ct, size = await _download_direct_with_ranges(
                client=client,
                url=info["url"],
                base_headers=info.get("http_headers") or {},
                known_length=info.get("content_length"),
                tmp_raw=tmp_raw,
                video_id=video_id,
            )
            if size > MIN_VALID_AUDIO_BYTES:
                is_m4a = (
                    info.get("ext") in ("m4a", "mp4")
                    or "audio/mp4" in resp_ct
                    or "video/mp4" in resp_ct
                )
                if is_m4a:
                    os.replace(tmp_raw, target)
                else:
                    await asyncio.to_thread(_remux_to_m4a_sync, tmp_raw, tmp_m4a)
                    os.replace(tmp_m4a, target)
                _enforce_cache_lru(protected_path=target)
                elapsed_ms = int((time.perf_counter() - start) * 1000)
                return target, str(info.get("source") or "yt-dlp"), elapsed_ms
            raise RuntimeError("Direct download produced file <= 10 KB")
        finally:
            tmp_raw.unlink(missing_ok=True)
            tmp_m4a.unlink(missing_ok=True)
    except ExtractionError as exc:
        attempts.extend(exc.attempts)
    except Exception as exc:
        attempts.append({"tier": "direct-range-download", "ms": int((time.perf_counter() - start) * 1000), "ok": False, "error": str(exc)})

    fb_start = time.perf_counter()
    try:
        src = await asyncio.wait_for(
            asyncio.to_thread(_ytdlp_download_m4a_sync, video_id, target),
            timeout=DOWNLOAD_TOTAL_TIMEOUT_SECONDS,
        )
        elapsed_ms = int((time.perf_counter() - start) * 1000)
        return target, src, elapsed_ms
    except Exception as exc:
        attempts.append(
            {
                "tier": "yt-dlp-download",
                "ms": int((time.perf_counter() - fb_start) * 1000),
                "ok": False,
                "error": str(exc),
            }
        )

    raise ExtractionError("Backend audio download failed", attempts)


def _parse_range_header(range_header: str, file_size: int) -> Optional[Tuple[int, int]]:
    match = re.match(r"^bytes=(\d*)-(\d*)$", range_header.strip())
    if not match:
        return None
    start_str, end_str = match.groups()
    if not start_str and not end_str:
        return None
    if start_str:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1
    else:
        suffix = int(end_str)
        start = max(0, file_size - suffix)
        end = file_size - 1
    if start >= file_size or start > end:
        return None
    end = min(end, file_size - 1)
    return start, end


def _parse_open_range(range_header: Optional[str]) -> Optional[Tuple[int, Optional[int]]]:
    """Parse a client Range before the total size is known. None means pass it through as is."""
    if not range_header:
        return 0, None
    match = re.match(r"^bytes=(\d+)-(\d*)$", range_header.strip())
    if not match:
        return None
    start = int(match.group(1))
    end = int(match.group(2)) if match.group(2) else None
    if end is not None and end < start:
        return None
    return start, end


def _chunk_range(start: int, end: Optional[int]) -> str:
    chunk_end = start + RANGE_CHUNK_BYTES - 1
    return f"bytes={start}-{chunk_end if end is None else min(chunk_end, end)}"


def _content_range_total(value: Optional[str]) -> Optional[int]:
    match = re.match(r"^bytes \d+-\d+/(\d+)$", (value or "").strip())
    return int(match.group(1)) if match else None


def _serve_cached_file(
    file_path: Path,
    video_id: str,
    mode: str,
    source_header: str,
    resolve_ms: int,
    range_header: Optional[str] = None,
) -> StreamingResponse:
    file_size = file_path.stat().st_size
    os.utime(file_path, None)

    base_headers: Dict[str, str] = {
        "Accept-Ranges": "bytes",
        "Content-Type": "audio/mp4",
        "X-Pulse-Source": source_header,
        "X-Pulse-Mode": mode,
        "X-Pulse-Resolve-Ms": str(resolve_ms),
    }
    if mode == "download":
        base_headers["Content-Disposition"] = f'inline; filename="{video_id}.m4a"'

    byte_range = _parse_range_header(range_header, file_size) if range_header else None
    if range_header and byte_range is None:
        raise HTTPException(
            status_code=416,
            detail="Requested Range Not Satisfiable",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    if byte_range is not None:
        start, end = byte_range
        length = end - start + 1
        base_headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
        base_headers["Content-Length"] = str(length)
        status_code = 206
    else:
        start, end = 0, file_size - 1
        base_headers["Content-Length"] = str(file_size)
        status_code = 200

    async def file_iterator():
        chunk_size = 65536
        remaining = end - start + 1
        with open(file_path, "rb") as fh:
            fh.seek(start)
            while remaining > 0:
                data = fh.read(min(chunk_size, remaining))
                if not data:
                    break
                remaining -= len(data)
                yield data

    return StreamingResponse(file_iterator(), status_code=status_code, headers=base_headers)


def _get_radio_sync(video_id: str) -> List[Dict[str, Any]]:
    ytmusic = YTMusic()
    watch = ytmusic.get_watch_playlist(videoId=video_id, limit=16)
    raw_tracks = watch.get("tracks") or []
    tracks: List[Dict[str, Any]] = []
    for item in raw_tracks:
        normalized = _normalize_ytmusic_track(item)
        if not normalized:
            continue
        if normalized["video_id"] == video_id:
            continue
        if item.get("length"):
            normalized["duration"] = str(item["length"])
        tracks.append(normalized)
        if len(tracks) >= 15:
            break
    return tracks


@app.get("/health")
@app.get("/api/health")
async def health() -> Dict[str, Any]:
    pot_ready = False
    pot_version: Optional[str] = None
    try:
        client = get_http_client()
        resp = await client.get(f"{POT_SERVER_URL}/ping", timeout=1.0)
        if resp.status_code == 200:
            pot_ready = True
            try:
                payload = resp.json()
                if isinstance(payload, dict) and payload.get("version") is not None:
                    pot_version = str(payload["version"])
            except Exception:
                pot_version = None
    except Exception:
        pot_ready = False

    return {
        "status": "ok",
        "cookieless": True,
        "potProviderReady": pot_ready,
        "potServerVersion": pot_version,
        "proxyConfigured": bool(YTDLP_PROXY),
        "fallbackInstancesReady": fallback_pool.ready_count(),
        "cachedTracks": _count_cached_tracks(),
        "ytDlpVersion": getattr(yt_dlp.version, "__version__", "unknown"),
    }


@app.get("/api/debug/resolve/{video_id}")
async def debug_resolve(
    video_id: str,
    mode: str = Query("stream"),
    exp: Optional[int] = Query(default=None),
    sig: Optional[str] = Query(default=None),
    x_pulse_secret: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    _validate_video_id(video_id)
    verify_audio_auth(
        video_id=video_id,
        mode=mode,
        exp=exp,
        sig=sig,
        x_pulse_secret=x_pulse_secret,
    )
    start = time.perf_counter()
    try:
        info, attempts = await _extract_stream_fast(video_id)
        total_ms = int((time.perf_counter() - start) * 1000)
        return {
            "ok": True,
            "source": info.get("source"),
            "totalMs": total_ms,
            "contentType": info.get("content_type"),
            "contentLength": info.get("content_length"),
            "rssMb": _get_rss_mb(),
            "attempts": attempts,
        }
    except ExtractionError as exc:
        total_ms = int((time.perf_counter() - start) * 1000)
        return {
            "ok": False,
            "source": None,
            "totalMs": total_ms,
            "contentType": None,
            "contentLength": None,
            "rssMb": _get_rss_mb(),
            "attempts": exc.attempts,
        }


@app.get("/api/search", dependencies=[Depends(verify_secret)])
async def search(
    q: str = Query(..., min_length=1),
    mode: Literal["music", "video"] = Query("music"),
) -> Dict[str, Any]:
    try:
        if mode == "music":
            results = await asyncio.to_thread(_search_music_sync, q)
        else:
            results = await asyncio.to_thread(_search_video_sync, q)
        return {"query": q, "mode": mode, "results": results}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Search failed: {exc}") from exc


@app.get("/api/stream/{video_id}", dependencies=[Depends(verify_secret)])
async def get_stream(video_id: str) -> Dict[str, Any]:
    _validate_video_id(video_id)
    cached = resolved_url_cache.get(video_id)
    if cached is not None:
        return {**cached, "cached": True}

    try:
        data, _ = await _resolve_video_url(video_id)
        return {**data, "cached": False}
    except ExtractionError as exc:
        return JSONResponse(
            status_code=503,
            content={"detail": str(exc), "attempts": exc.attempts},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stream extraction failed: {exc}") from exc


@app.get("/api/audio/{video_id}")
async def proxy_audio_stream(
    video_id: str,
    request: Request,
    mode: Literal["stream", "download"] = Query("stream"),
    exp: Optional[int] = Query(default=None),
    sig: Optional[str] = Query(default=None),
    x_pulse_secret: Optional[str] = Header(default=None),
    title: Optional[str] = Query(default=None),
    artist: Optional[str] = Query(default=None),
):
    del title, artist
    _validate_video_id(video_id)
    verify_audio_auth(
        video_id=video_id,
        mode=mode,
        exp=exp,
        sig=sig,
        x_pulse_secret=x_pulse_secret,
    )

    range_header = request.headers.get("range")
    cached_file = _cache_path(video_id)

    # Mode B: Reliable backend download -> chunked Range cache -> full .m4a delivery
    if mode == "download":
        try:
            file_path, source_name, resolve_ms = await _download_m4a_to_cache(video_id)
        except ExtractionError as exc:
            return JSONResponse(
                status_code=503,
                content={"detail": str(exc), "attempts": exc.attempts},
            )
        except HTTPException:
            raise
        except Exception as exc:
            return JSONResponse(
                status_code=503,
                content={"detail": f"Backend audio download failed: {exc}", "attempts": []},
            )
        return _serve_cached_file(
            file_path,
            video_id,
            "download",
            source_name,
            resolve_ms,
            range_header=range_header,
        )

    # Mode A: Fast playback from cache if already present, else direct proxy-stream
    if cached_file.exists() and cached_file.stat().st_size > MIN_VALID_AUDIO_BYTES:
        return _serve_cached_file(
            cached_file,
            video_id,
            "stream",
            "cache",
            0,
            range_header=range_header,
        )

    try:
        info, resolve_ms = await _resolve_video_url(video_id)
    except ExtractionError as exc:
        return JSONResponse(
            status_code=503,
            content={"detail": str(exc), "attempts": exc.attempts},
        )
    except HTTPException:
        raise
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={"detail": f"Stream extraction failed: {exc}", "attempts": []},
        )

    client = get_http_client()
    upstream = None
    wanted = _parse_open_range(range_header)
    upstream_range = _chunk_range(*wanted) if wanted else range_header
    for attempt in range(2):
        headers: Dict[str, str] = {
            str(k): str(v)
            for k, v in (info.get("http_headers") or {}).items()
            if isinstance(k, str) and isinstance(v, str)
        }
        if upstream_range:
            headers["Range"] = upstream_range

        req = client.build_request("GET", info["url"], headers=headers)
        try:
            upstream = await client.send(req, stream=True, follow_redirects=False)
        except Exception as exc:
            if attempt == 0:
                resolved_url_cache.delete(video_id)
                try:
                    info, resolve_ms = await _resolve_video_url(video_id, force_refresh=True)
                    continue
                except ExtractionError as re_exc:
                    return JSONResponse(
                        status_code=503,
                        content={"detail": str(re_exc), "attempts": re_exc.attempts},
                    )
            return JSONResponse(
                status_code=503,
                content={"detail": f"Upstream audio fetch failed: {exc}", "attempts": []},
            )

        if upstream.status_code in (403, 410) and attempt == 0:
            await upstream.aclose()
            upstream = None
            resolved_url_cache.delete(video_id)
            try:
                info, resolve_ms = await _resolve_video_url(video_id, force_refresh=True)
                continue
            except ExtractionError as re_exc:
                return JSONResponse(
                    status_code=503,
                    content={"detail": str(re_exc), "attempts": re_exc.attempts},
                )
        break

    assert upstream is not None
    resp_headers: Dict[str, str] = {
        "Accept-Ranges": upstream.headers.get("accept-ranges", "bytes"),
        "Content-Type": upstream.headers.get("content-type", info.get("content_type", "audio/mp4")),
        "X-Pulse-Source": str(info.get("source") or "yt-dlp"),
        "X-Pulse-Mode": "stream",
        "X-Pulse-Resolve-Ms": str(resolve_ms),
    }
    for key in ("content-length", "content-range", "cache-control"):
        if key in upstream.headers:
            resp_headers[key] = upstream.headers[key]

    status_code = upstream.status_code
    total = _content_range_total(upstream.headers.get("content-range"))
    chunked = wanted is not None and status_code == 206 and total is not None
    start, last = 0, 0
    if chunked:
        # The client sees one response covering its whole range; chunking is upstream only.
        start = wanted[0]
        last = total - 1 if wanted[1] is None else min(wanted[1], total - 1)
        resp_headers["Content-Length"] = str(last - start + 1)
        resp_headers.pop("content-length", None)
        resp_headers.pop("content-range", None)
        if range_header:
            resp_headers["Content-Range"] = f"bytes {start}-{last}/{total}"
        else:
            status_code = 200

    async def stream_body():
        current = upstream
        stream_info = info
        offset = start
        refreshed = False
        try:
            while True:
                async for chunk in current.aiter_bytes(chunk_size=65536):
                    offset += len(chunk)
                    yield chunk
                if not chunked or offset > last:
                    return
                await current.aclose()

                headers = {
                    **(stream_info.get("http_headers") or {}),
                    "Range": _chunk_range(offset, last),
                }
                current = await client.send(
                    client.build_request("GET", stream_info["url"], headers=headers),
                    stream=True,
                    follow_redirects=False,
                )
                if current.status_code in (403, 410) and not refreshed:
                    # The signed URL died mid-track: resolve once more and resume at offset.
                    refreshed = True
                    await current.aclose()
                    resolved_url_cache.delete(video_id)
                    stream_info, _ = await _resolve_video_url(video_id, force_refresh=True)
                    headers = {
                        **(stream_info.get("http_headers") or {}),
                        "Range": _chunk_range(offset, last),
                    }
                    current = await client.send(
                        client.build_request("GET", stream_info["url"], headers=headers),
                        stream=True,
                        follow_redirects=False,
                    )
                if (
                    current.status_code != 206
                    or _content_range_total(current.headers.get("content-range")) != total
                ):
                    raise RuntimeError(
                        f"Upstream HTTP {current.status_code} while resuming at byte {offset}"
                    )
        finally:
            await current.aclose()

    return StreamingResponse(
        stream_body(),
        status_code=status_code,
        headers=resp_headers,
    )


class PhonePinRequest(BaseModel):
    phoneNumber: str
    pin: str


@app.post("/api/auth/phone/signup", dependencies=[Depends(verify_secret)])
async def auth_phone_signup(payload: PhonePinRequest):
    try:
        status, body = await asyncio.to_thread(
            signup_phone_pin_sync, payload.phoneNumber, payload.pin
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


@app.post("/api/auth/phone/login", dependencies=[Depends(verify_secret)])
async def auth_phone_login(payload: PhonePinRequest):
    try:
        status, body = await asyncio.to_thread(
            login_phone_pin_sync, payload.phoneNumber, payload.pin
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


class LinkedEmailLoginRequest(BaseModel):
    email: str
    password: str
    firebaseApiKey: str


@app.post("/api/auth/linked-login", dependencies=[Depends(verify_secret)])
async def auth_linked_login(payload: LinkedEmailLoginRequest):
    try:
        status, body = await asyncio.to_thread(
            login_linked_email_sync,
            payload.email,
            payload.password,
            payload.firebaseApiKey,
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


class PinSignupRequest(BaseModel):
    email: Optional[str] = None
    phoneNumber: Optional[str] = None
    pin: Optional[str] = None
    password: Optional[str] = None


class PinLoginRequest(BaseModel):
    identifier: str
    pin: Optional[str] = None
    password: Optional[str] = None
    secret: Optional[str] = None


class PinLinkRequest(BaseModel):
    email: Optional[str] = None
    phoneNumber: Optional[str] = None
    pin: Optional[str] = None
    password: Optional[str] = None


@app.post("/api/auth/pin/signup", dependencies=[Depends(verify_secret)])
async def auth_pin_signup(payload: PinSignupRequest):
    try:
        status, body = await asyncio.to_thread(
            signup_pin_sync, payload.email, payload.phoneNumber, payload.pin, payload.password
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


@app.post("/api/auth/pin/login", dependencies=[Depends(verify_secret)])
async def auth_pin_login(payload: PinLoginRequest):
    try:
        status, body = await asyncio.to_thread(
            login_pin_sync, payload.identifier, payload.pin, payload.password, payload.secret
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


@app.post("/api/auth/pin/link", dependencies=[Depends(verify_secret)])
async def auth_pin_link(
    payload: PinLinkRequest, authorization: str = Header(default="")
):
    id_token = (
        authorization[7:].strip()
        if authorization.lower().startswith("bearer ")
        else ""
    )
    if not id_token:
        return phone_error_response(
            401, {"code": "INVALID_TOKEN", "detail": "Missing Firebase ID token."}
        )
    try:
        status, body = await asyncio.to_thread(
            link_pin_account_sync,
            id_token,
            payload.email,
            payload.phoneNumber,
            payload.pin,
            payload.password,
        )
        if status != 200:
            return phone_error_response(status, body)
        return body
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            return phone_error_response(exc.status_code, exc.detail)
        raise


@app.get("/api/radio/{video_id}", dependencies=[Depends(verify_secret)])
async def get_radio(video_id: str) -> Dict[str, Any]:
    try:
        tracks = await asyncio.to_thread(_get_radio_sync, video_id)
        return {"video_id": video_id, "tracks": tracks}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Radio lookup failed: {exc}") from exc


def verify_relay_auth(
    url: str,
    exp: int,
    sig: str,
    b64headers: Optional[str] = None,
) -> None:
    if int(time.time()) > exp:
        raise HTTPException(status_code=401, detail="Relay URL expired")
    msg = f"relay:{url}:{exp}:{b64headers}" if b64headers else f"relay:{url}:{exp}"
    expected = hmac.new(
        PULSE_API_SECRET.encode("utf-8"), msg.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, sig.strip().lower()):
        raise HTTPException(status_code=401, detail="Invalid relay signature")


def _check_ip_safe(ip_str: str) -> None:
    ip_obj = ipaddress.ip_address(ip_str)
    if (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        raise HTTPException(status_code=400, detail=f"Blocked IP range: {ip_str}")


def _validate_relay_url_sync(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Relay URL must use HTTPS")

    hostname = parsed.hostname.strip().lower()
    if hostname in ("localhost", "ip6-localhost") or hostname.endswith(".localhost") or hostname.endswith(".local"):
        raise HTTPException(status_code=400, detail="Blocked local hostname")

    # If hostname is an IP literal, validate it directly before DNS lookup
    try:
        _check_ip_safe(hostname)
        return
    except ValueError:
        pass

    try:
        addr_infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror as exc:
        raise HTTPException(status_code=400, detail=f"Could not resolve hostname: {exc}") from exc

    if not addr_infos:
        raise HTTPException(status_code=400, detail="Hostname resolved to no addresses")

    for info in addr_infos:
        sockaddr = info[4]
        if sockaddr and isinstance(sockaddr[0], str):
            _check_ip_safe(sockaddr[0])


def _decode_b64_headers(b64headers: Optional[str]) -> Dict[str, str]:
    if not b64headers:
        return {}
    try:
        padded = b64headers + "=" * (-len(b64headers) % 4)
        raw = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
        data = json.loads(raw)
        if not isinstance(data, dict):
            return {}
        blocked = {"host", "content-length", "connection", "transfer-encoding"}
        return {
            str(k): str(v)
            for k, v in data.items()
            if isinstance(k, str) and isinstance(v, str) and k.lower() not in blocked
        }
    except Exception:
        return {}


DEFAULT_RELAY_HEADERS: Dict[str, str] = {
    "User-Agent": (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 "
        "Mobile/15E148 Safari/604.1"
    ),
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
}


def _sanitize_error_snippet(raw_bytes: bytes, limit: int = 120) -> str:
    if not raw_bytes:
        return ""
    text = raw_bytes.decode("utf-8", errors="replace")
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


@app.get("/api/relay")
async def relay_audio(
    request: Request,
    url: str = Query(..., min_length=8),
    exp: int = Query(...),
    sig: str = Query(..., min_length=16),
    b64headers: Optional[str] = Query(default=None),
):
    verify_relay_auth(url=url, exp=exp, sig=sig, b64headers=b64headers)
    await asyncio.to_thread(_validate_relay_url_sync, url)

    upstream_headers: Dict[str, str] = dict(DEFAULT_RELAY_HEADERS)
    extra_headers = _decode_b64_headers(b64headers)
    existing_lower = {k.lower(): k for k in upstream_headers}
    for k, v in extra_headers.items():
        if k.lower() in existing_lower:
            del upstream_headers[existing_lower[k.lower()]]
        upstream_headers[k] = v

    range_header = request.headers.get("range")
    if range_header:
        upstream_headers["Range"] = range_header

    hostname = urlparse(url).hostname or "unknown"
    client = get_http_client()
    retry_delays = (1.5, 2.5)
    upstream = None
    last_status = 502
    last_snippet = ""
    attempts_made = 0

    for attempt in range(len(retry_delays) + 1):
        attempts_made = attempt + 1
        req = client.build_request(
            "GET",
            url,
            headers=upstream_headers,
            timeout=httpx.Timeout(connect=5.0, read=20.0, write=12.0, pool=5.0),
        )
        try:
            upstream = await client.send(req, stream=True, follow_redirects=False)
        except Exception as exc:
            if attempt < len(retry_delays):
                await asyncio.sleep(retry_delays[attempt])
                continue
            return JSONResponse(
                status_code=502,
                content={
                    "detail": (
                        f"Relay upstream ({hostname}) fetch failed after "
                        f"{attempts_made} attempt(s): {exc}"
                    )
                },
            )

        if upstream.status_code in (200, 206):
            break

        last_status = upstream.status_code
        try:
            body_bytes = await upstream.aread()
            last_snippet = _sanitize_error_snippet(body_bytes[:1024])
        except Exception:
            last_snippet = ""
        finally:
            await upstream.aclose()
            upstream = None

        if last_status in (502, 503, 504) and attempt < len(retry_delays):
            await asyncio.sleep(retry_delays[attempt])
            continue

        suffix = f": {last_snippet}" if last_snippet else ""
        return JSONResponse(
            status_code=502,
            content={
                "detail": (
                    f"Relay upstream ({hostname}) returned HTTP {last_status} "
                    f"after {attempts_made} attempt(s){suffix}"
                )
            },
        )

    assert upstream is not None
    raw_ct = (upstream.headers.get("content-type") or "").split(";")[0].strip().lower()
    if raw_ct.startswith("text/html") or raw_ct.startswith("application/json"):
        await upstream.aclose()
        return JSONResponse(
            status_code=502,
            content={
                "detail": f"Relay upstream ({hostname}) returned non-audio content-type: {raw_ct}"
            },
        )

    if not raw_ct or raw_ct == "application/octet-stream":
        disp = (upstream.headers.get("content-disposition") or "").lower()
        hint = f"{url.lower()} {disp}"
        normalized_ct = "audio/mp4" if (".m4a" in hint or ".mp4" in hint) else "audio/mpeg"
    else:
        normalized_ct = upstream.headers.get("content-type", "audio/mpeg")

    resp_headers: Dict[str, str] = {
        "Accept-Ranges": upstream.headers.get("accept-ranges", "bytes"),
        "Content-Type": normalized_ct,
        "X-Pulse-Source": "rapidapi-relay",
    }
    for key in ("content-length", "content-range", "cache-control", "content-disposition"):
        if key in upstream.headers:
            resp_headers[key] = upstream.headers[key]

    async def stream_body():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await upstream.aclose()

    return StreamingResponse(
        stream_body(),
        status_code=upstream.status_code,
        headers=resp_headers,
    )
