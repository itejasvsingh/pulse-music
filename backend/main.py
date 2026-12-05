import asyncio
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple

import httpx
import yt_dlp
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from ytmusicapi import YTMusic

CACHE_DIR = Path(os.getenv("PULSE_CACHE_DIR", "/tmp/pulse_cache"))
CACHE_MAX_BYTES = 250 * 1024 * 1024  # 250 MB LRU cap
POT_SERVER_URL = "http://127.0.0.1:4416"
YTDLP_PROXY = os.getenv("YTDLP_PROXY", "").strip()
COOKIELESS_CLIENTS = ["mweb", "android_vr", "tv_simply", "web"]

INVIDIOUS_HEALTH_URL = "https://api.invidious.io/instances.json?sort_by=health"
INSTANCE_REFRESH_SECONDS = 6 * 3600
INSTANCE_COOLDOWN_SECONDS = 15 * 60
FALLBACK_TIMEOUT_SECONDS = 4.0

DEFAULT_PIPED_INSTANCES = [
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
]

SAFE_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class TTLCache:
    """Thread-safe in-memory TTL cache for extracted stream metadata."""

    def __init__(self, ttl_seconds: int = 1800) -> None:
        self._ttl = ttl_seconds
        self._store: Dict[Tuple[str, str], Tuple[float, Dict[str, Any]]] = {}
        self._lock = threading.Lock()

    def get(self, key: Tuple[str, str]) -> Optional[Dict[str, Any]]:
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

    def set(self, key: Tuple[str, str], value: Dict[str, Any]) -> None:
        now = time.monotonic()
        expires_at = now + self._ttl
        with self._lock:
            expired_keys = [k for k, (exp, _) in self._store.items() if now >= exp]
            for k in expired_keys:
                del self._store[k]
            self._store[key] = (expires_at, value)


stream_cache = TTLCache(ttl_seconds=1800)
PULSE_API_SECRET = os.getenv("PULSE_API_SECRET", "").strip()
if not PULSE_API_SECRET:
    raise RuntimeError("PULSE_API_SECRET environment variable must be set")


def verify_secret(x_pulse_secret: Optional[str] = Header(default=None)) -> None:
    if x_pulse_secret != PULSE_API_SECRET:
        raise HTTPException(status_code=401, detail="Unauthorized")


app = FastAPI(title="Pulse YouTube Backend", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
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
        until = self._cooldown_until.get(base_url, 0.0)
        return now >= until

    def refresh_if_needed(self) -> None:
        if os.getenv("INVIDIOUS_INSTANCES", "").strip():
            return
        now = time.monotonic()
        with self._lock:
            if self._invidious and (now - self._last_refresh) < INSTANCE_REFRESH_SECONDS:
                return

        discovered: List[str] = []
        try:
            with httpx.Client(timeout=FALLBACK_TIMEOUT_SECONDS, follow_redirects=True) as client:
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
        files.append((stat.st_atime or stat.st_mtime, stat.st_size, entry))

    if total_size <= CACHE_MAX_BYTES:
        return

    files.sort(key=lambda item: item[0])  # oldest first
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


def _build_ytdlp_opts(client: str, download_outtmpl: Optional[str] = None) -> Dict[str, Any]:
    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "format": "bestaudio[ext=m4a]/bestaudio",
        "noplaylist": True,
        "source_address": "0.0.0.0",
        "extractor_args": {
            "youtube": {"player_client": [client]},
            "youtubepot-bgutilhttp": {"base_url": [POT_SERVER_URL]},
        },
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


def _extract_via_fallback_sync(video_id: str) -> Dict[str, Any]:
    candidates = fallback_pool.get_candidates()
    last_err: Optional[Exception] = None

    with httpx.Client(timeout=FALLBACK_TIMEOUT_SECONDS, follow_redirects=True) as client:
        for kind, base_url in candidates:
            try:
                if kind == "invidious":
                    resp = client.get(f"{base_url}/api/v1/videos/{video_id}")
                    if resp.status_code != 200:
                        fallback_pool.mark_failed(base_url)
                        continue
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
                        continue
                    return {
                        "video_id": video_id,
                        "url": m4a_streams[0]["url"],
                        "http_headers": {},
                        "title": data.get("title") or "Untitled",
                        "artist": data.get("author") or "Unknown",
                        "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                        "duration": _format_duration(data.get("lengthSeconds")),
                        "ext": "m4a",
                        "source": "invidious",
                    }

                resp = client.get(f"{base_url}/streams/{video_id}")
                if resp.status_code != 200:
                    fallback_pool.mark_failed(base_url)
                    continue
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
                    continue
                return {
                    "video_id": video_id,
                    "url": m4a_streams[0]["url"],
                    "http_headers": {},
                    "title": data.get("title") or "Untitled",
                    "artist": data.get("uploader") or "Unknown",
                    "thumbnail": data.get("thumbnailUrl") or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                    "duration": _format_duration(data.get("duration")),
                    "ext": "m4a",
                    "source": "piped",
                }
            except Exception as exc:
                last_err = exc
                fallback_pool.mark_failed(base_url)

    raise RuntimeError(f"All fallback instances failed: {last_err or 'no healthy instances'}")


def _extract_stream_sync(video_id: str) -> Dict[str, Any]:
    url = f"https://www.youtube.com/watch?v={video_id}"
    last_err: Optional[Exception] = None

    for client_name in COOKIELESS_CLIENTS:
        ydl_opts = _build_ytdlp_opts(client_name)
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
            stream_url = (info or {}).get("url")
            if not stream_url and (info or {}).get("requested_formats"):
                stream_url = info["requested_formats"][0].get("url")
            if stream_url:
                return {
                    "video_id": video_id,
                    "url": stream_url,
                    "http_headers": info.get("http_headers") or {},
                    "title": info.get("title") or "Untitled",
                    "artist": info.get("artist") or info.get("uploader") or info.get("channel") or "Unknown",
                    "thumbnail": _pick_thumbnail(info, video_id),
                    "duration": _format_duration(info.get("duration")),
                    "ext": info.get("ext") or "m4a",
                    "source": "yt-dlp",
                }
        except Exception as exc:
            last_err = exc

    try:
        return _extract_via_fallback_sync(video_id)
    except Exception as fb_exc:
        raise RuntimeError(f"yt-dlp failed ({last_err}); fallback failed ({fb_exc})") from fb_exc


def _download_m4a_to_cache_sync(video_id: str) -> Tuple[Path, str]:
    target = _cache_path(video_id)
    if target.exists() and target.stat().st_size > 0:
        os.utime(target, None)
        return target, "cache"

    url = f"https://www.youtube.com/watch?v={video_id}"
    token = uuid.uuid4().hex[:8]
    tmp_stem = CACHE_DIR / f"{video_id}.tmp.{token}"
    tmp_m4a = Path(f"{tmp_stem}.m4a")
    last_err: Optional[Exception] = None

    for client_name in COOKIELESS_CLIENTS:
        ydl_opts = _build_ytdlp_opts(client_name, download_outtmpl=f"{tmp_stem}.%(ext)s")
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([url])
            if tmp_m4a.exists() and tmp_m4a.stat().st_size > 0:
                os.replace(tmp_m4a, target)
                _enforce_cache_lru(protected_path=target)
                return target, "yt-dlp"
        except Exception as exc:
            last_err = exc
            for leftover in CACHE_DIR.glob(f"{video_id}.tmp.{token}*"):
                leftover.unlink(missing_ok=True)

    # Fallback tier: resolve URL via Invidious/Piped and download atomically
    try:
        fb_info = _extract_via_fallback_sync(video_id)
        with httpx.Client(timeout=60.0, follow_redirects=True) as client:
            with client.stream("GET", fb_info["url"], headers=fb_info.get("http_headers") or {}) as resp:
                resp.raise_for_status()
                with open(tmp_m4a, "wb") as fh:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        fh.write(chunk)
        if tmp_m4a.exists() and tmp_m4a.stat().st_size > 0:
            os.replace(tmp_m4a, target)
            _enforce_cache_lru(protected_path=target)
            return target, str(fb_info.get("source") or "piped")
    except Exception as fb_exc:
        tmp_m4a.unlink(missing_ok=True)
        raise RuntimeError(f"Download failed via yt-dlp ({last_err}) and fallback ({fb_exc})") from fb_exc

    raise RuntimeError("Download produced empty file")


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


def _serve_cached_file(
    file_path: Path,
    video_id: str,
    mode: str,
    source_header: str,
    range_header: Optional[str] = None,
) -> StreamingResponse:
    file_size = file_path.stat().st_size
    os.utime(file_path, None)

    base_headers: Dict[str, str] = {
        "Accept-Ranges": "bytes",
        "Content-Type": "audio/mp4",
        "X-Pulse-Source": source_header,
        "X-Pulse-Mode": mode,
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
        async with httpx.AsyncClient(timeout=1.0) as client:
            resp = await client.get(f"{POT_SERVER_URL}/ping")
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
    cache_key = (video_id, "audio")
    cached = stream_cache.get(cache_key)
    if cached is not None:
        return {**cached, "cached": True}

    try:
        data = await asyncio.to_thread(_extract_stream_sync, video_id)
        stream_cache.set(cache_key, data)
        return {**data, "cached": False}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stream extraction failed: {exc}") from exc


@app.get("/api/audio/{video_id}", dependencies=[Depends(verify_secret)])
async def proxy_audio_stream(
    video_id: str,
    request: Request,
    mode: Literal["stream", "download"] = Query("stream"),
    title: Optional[str] = Query(default=None),
    artist: Optional[str] = Query(default=None),
):
    del title, artist  # accepted for diagnostics/routing symmetry
    _validate_video_id(video_id)
    range_header = request.headers.get("range")
    cached_file = _cache_path(video_id)

    # Mode B: Backend download -> atomic cache -> full .m4a delivery
    if mode == "download":
        try:
            file_path, source_name = await asyncio.to_thread(_download_m4a_to_cache_sync, video_id)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Backend audio download failed: {exc}") from exc
        return _serve_cached_file(file_path, video_id, "download", source_name, range_header=range_header)

    # Mode A: Fast playback from cache if already present, else direct proxy-stream
    if cached_file.exists() and cached_file.stat().st_size > 0:
        return _serve_cached_file(cached_file, video_id, "stream", "cache", range_header=range_header)

    cache_key = (video_id, "audio")
    info = stream_cache.get(cache_key)
    if info is None:
        try:
            info = await asyncio.to_thread(_extract_stream_sync, video_id)
            stream_cache.set(cache_key, info)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Stream extraction failed: {exc}") from exc

    headers: Dict[str, str] = {}
    for k, v in (info.get("http_headers") or {}).items():
        if isinstance(k, str) and isinstance(v, str):
            headers[k] = v
    if range_header:
        headers["Range"] = range_header

    client = httpx.AsyncClient(follow_redirects=True, timeout=30.0)
    req = client.build_request("GET", info["url"], headers=headers)
    try:
        upstream = await client.send(req, stream=True)
    except Exception as exc:
        await client.aclose()
        raise HTTPException(
            status_code=502, detail=f"Upstream audio fetch failed: {exc}"
        ) from exc

    resp_headers: Dict[str, str] = {
        "Accept-Ranges": upstream.headers.get("accept-ranges", "bytes"),
        "Content-Type": upstream.headers.get("content-type", "audio/mp4"),
        "X-Pulse-Source": str(info.get("source") or "yt-dlp"),
        "X-Pulse-Mode": "stream",
    }
    for key in ("content-length", "content-range", "cache-control"):
        if key in upstream.headers:
            resp_headers[key] = upstream.headers[key]

    async def stream_body():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        stream_body(),
        status_code=upstream.status_code,
        headers=resp_headers,
    )


@app.get("/api/radio/{video_id}", dependencies=[Depends(verify_secret)])
async def get_radio(video_id: str) -> Dict[str, Any]:
    try:
        tracks = await asyncio.to_thread(_get_radio_sync, video_id)
        return {"video_id": video_id, "tracks": tracks}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Radio lookup failed: {exc}") from exc
