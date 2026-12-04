import asyncio
import os
import threading
import time
from typing import Any, Dict, List, Literal, Optional, Tuple

import httpx
import yt_dlp
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from ytmusicapi import YTMusic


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


app = FastAPI(title="Pulse YouTube Backend", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
    }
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


def _extract_stream_sync(video_id: str) -> Dict[str, Any]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "format": "bestaudio[ext=m4a]/bestaudio",
        "skip_download": True,
        "noplaylist": True,
    }
    url = f"https://www.youtube.com/watch?v={video_id}"
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    stream_url = info.get("url")
    if not stream_url and info.get("requested_formats"):
        stream_url = info["requested_formats"][0].get("url")
    if not stream_url:
        raise RuntimeError("Could not extract playable audio stream URL")

    return {
        "video_id": video_id,
        "url": stream_url,
        "http_headers": info.get("http_headers") or {},
        "title": info.get("title") or "Untitled",
        "artist": info.get("artist") or info.get("uploader") or info.get("channel") or "Unknown",
        "thumbnail": _pick_thumbnail(info, video_id),
        "duration": _format_duration(info.get("duration")),
        "ext": info.get("ext") or "m4a",
    }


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


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "yt_dlp_version": getattr(yt_dlp.version, "__version__", "unknown"),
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
async def proxy_audio_stream(video_id: str, request: Request):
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
    range_header = request.headers.get("range")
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
