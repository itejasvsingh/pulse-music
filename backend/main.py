import asyncio
import re
import shutil
import tempfile
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple

import yt_dlp
from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from ytmusicapi import YTMusic

from database import (
    add_like,
    add_track_to_playlist,
    create_playlist,
    delete_playlist,
    get_likes,
    get_playlist_with_tracks,
    get_playlists,
    init_db,
    remove_like,
    remove_track_from_playlist,
)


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


stream_cache = TTLCache(ttl_seconds=1800)  # 30 minutes


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Pulse API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TrackPayload(BaseModel):
    video_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    artist: str = "Unknown Artist"
    thumbnail: str = ""
    duration: str = "0:00"
    media_type: Literal["music", "video"] = "music"


class PlaylistCreatePayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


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
    artist_names = [a.get("name", "") for a in artists if isinstance(a, dict) and a.get("name")]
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


def _extract_stream_sync(video_id: str, media_type: Literal["audio", "video"]) -> Dict[str, Any]:
    fmt = "bestaudio[ext=m4a]/bestaudio" if media_type == "audio" else "best[ext=mp4]/best"
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "format": fmt,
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
        raise RuntimeError("Could not extract playable stream URL")

    return {
        "video_id": video_id,
        "url": stream_url,
        "title": info.get("title") or "Untitled",
        "artist": info.get("artist") or info.get("uploader") or info.get("channel") or "Unknown",
        "thumbnail": _pick_thumbnail(info, video_id),
        "duration": _format_duration(info.get("duration")),
        "ext": info.get("ext") or ("m4a" if media_type == "audio" else "mp4"),
        "media_type": media_type,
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
        # ytmusicapi watch_playlist uses `length` instead of `duration`
        if item.get("length"):
            normalized["duration"] = str(item["length"])
        tracks.append(normalized)
        if len(tracks) >= 15:
            break
    return tracks


def _get_lyrics_sync(video_id: str) -> Dict[str, Optional[str]]:
    ytmusic = YTMusic()
    watch = ytmusic.get_watch_playlist(videoId=video_id)
    lyrics_browse_id = watch.get("lyrics")
    if not lyrics_browse_id:
        return {"lyrics": None, "source": None}
    lyrics_data = ytmusic.get_lyrics(lyrics_browse_id)
    return {
        "lyrics": lyrics_data.get("lyrics"),
        "source": lyrics_data.get("source"),
    }


def _safe_filename(title: str, ext: str) -> str:
    cleaned = re.sub(r'[\\/*?:"<>|]+', "", title).strip()
    if not cleaned:
        cleaned = "pulse_media"
    return f"{cleaned[:100]}.{ext}"


def _download_media_sync(
    video_id: str, media_type: Literal["audio", "video"], tmp_dir: str
) -> Tuple[Path, str, str]:
    has_ffmpeg = shutil.which("ffmpeg") is not None
    outtmpl = str(Path(tmp_dir) / "%(id)s.%(ext)s")

    if media_type == "audio":
        ydl_opts: Dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "format": "bestaudio[ext=m4a]/bestaudio",
            "outtmpl": outtmpl,
            "noplaylist": True,
        }
        if has_ffmpeg:
            ydl_opts["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "m4a",
                }
            ]
        mime_type = "audio/mp4"
    else:
        if has_ffmpeg:
            fmt = "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[ext=mp4]/best"
        else:
            fmt = "best[height<=1080][ext=mp4]/best[ext=mp4]/best"
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "format": fmt,
            "outtmpl": outtmpl,
            "merge_output_format": "mp4",
            "noplaylist": True,
        }
        mime_type = "video/mp4"

    url = f"https://www.youtube.com/watch?v={video_id}"
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    files = [p for p in Path(tmp_dir).iterdir() if p.is_file()]
    if not files:
        raise RuntimeError("Download produced no output file")

    file_path = files[0]
    ext = file_path.suffix.lstrip(".") or ("m4a" if media_type == "audio" else "mp4")
    download_name = _safe_filename(info.get("title") or video_id, ext)
    return file_path, download_name, mime_type


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {"status": "ok", "ffmpeg": shutil.which("ffmpeg") is not None}


@app.get("/api/search")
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


@app.get("/api/stream/{video_id}")
async def get_stream(
    video_id: str,
    type: Literal["audio", "video"] = Query("audio"),
) -> Dict[str, Any]:
    cache_key = (video_id, type)
    cached = stream_cache.get(cache_key)
    if cached is not None:
        return {**cached, "cached": True}

    try:
        data = await asyncio.to_thread(_extract_stream_sync, video_id, type)
        stream_cache.set(cache_key, data)
        return {**data, "cached": False}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stream extraction failed: {exc}") from exc


@app.get("/api/radio/{video_id}")
async def get_radio(video_id: str) -> Dict[str, Any]:
    try:
        tracks = await asyncio.to_thread(_get_radio_sync, video_id)
        return {"video_id": video_id, "tracks": tracks}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Radio lookup failed: {exc}") from exc


@app.get("/api/lyrics/{video_id}")
async def get_lyrics(video_id: str) -> Dict[str, Any]:
    try:
        data = await asyncio.to_thread(_get_lyrics_sync, video_id)
        return {"video_id": video_id, **data}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Lyrics lookup failed: {exc}") from exc


@app.get("/api/download/{video_id}")
async def download_media(
    video_id: str,
    background_tasks: BackgroundTasks,
    type: Literal["audio", "video"] = Query("audio"),
):
    tmp_dir = tempfile.mkdtemp(prefix="pulse_dl_")
    try:
        file_path, filename, mime_type = await asyncio.to_thread(
            _download_media_sync, video_id, type, tmp_dir
        )
    except Exception as exc:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise HTTPException(status_code=502, detail=f"Download failed: {exc}") from exc

    background_tasks.add_task(shutil.rmtree, tmp_dir, True)
    return FileResponse(
        path=str(file_path),
        filename=filename,
        media_type=mime_type,
        background=background_tasks,
    )


# --- Likes Endpoints ---

@app.get("/api/likes")
async def list_likes() -> Dict[str, Any]:
    return {"tracks": get_likes()}


@app.post("/api/likes")
async def create_like(payload: TrackPayload) -> Dict[str, Any]:
    track = add_like(payload.model_dump())
    return {"track": track}


@app.delete("/api/likes/{video_id}")
async def delete_like(video_id: str) -> Dict[str, Any]:
    removed = remove_like(video_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Track not found in likes")
    return {"deleted": True, "video_id": video_id}


# --- Playlists Endpoints ---

@app.get("/api/playlists")
async def list_playlists() -> Dict[str, Any]:
    return {"playlists": get_playlists()}


@app.post("/api/playlists")
async def create_new_playlist(payload: PlaylistCreatePayload) -> Dict[str, Any]:
    playlist = create_playlist(payload.name)
    return {"playlist": playlist}


@app.get("/api/playlists/{playlist_id}")
async def get_playlist(playlist_id: int) -> Dict[str, Any]:
    playlist = get_playlist_with_tracks(playlist_id)
    if playlist is None:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return {"playlist": playlist}


@app.delete("/api/playlists/{playlist_id}")
async def remove_playlist(playlist_id: int) -> Dict[str, Any]:
    removed = delete_playlist(playlist_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return {"deleted": True, "playlist_id": playlist_id}


@app.post("/api/playlists/{playlist_id}/tracks")
async def add_playlist_track(playlist_id: int, payload: TrackPayload) -> Dict[str, Any]:
    track = add_track_to_playlist(playlist_id, payload.model_dump())
    if track is None:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return {"track": track}


@app.delete("/api/playlists/{playlist_id}/tracks/{video_id}")
async def delete_playlist_track(playlist_id: int, video_id: str) -> Dict[str, Any]:
    removed = remove_track_from_playlist(playlist_id, video_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Track not found in playlist")
    return {"deleted": True, "playlist_id": playlist_id, "video_id": video_id}
