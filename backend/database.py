import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

DB_PATH = Path(__file__).resolve().parent / "pulse_library.db"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS liked_tracks (
                video_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                thumbnail TEXT NOT NULL,
                duration TEXT NOT NULL,
                media_type TEXT NOT NULL DEFAULT 'music',
                added_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id INTEGER NOT NULL,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                thumbnail TEXT NOT NULL,
                duration TEXT NOT NULL,
                media_type TEXT NOT NULL DEFAULT 'music',
                added_at TEXT NOT NULL,
                PRIMARY KEY (playlist_id, video_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
            )
            """
        )
        conn.commit()


# --- Likes CRUD ---

def get_likes() -> List[Dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT video_id, title, artist, thumbnail, duration, media_type, added_at "
            "FROM liked_tracks ORDER BY added_at DESC"
        ).fetchall()
        return [dict(row) for row in rows]


def add_like(track: Dict[str, Any]) -> Dict[str, Any]:
    added_at = _utc_now_iso()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO liked_tracks (video_id, title, artist, thumbnail, duration, media_type, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(video_id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                thumbnail = excluded.thumbnail,
                duration = excluded.duration,
                media_type = excluded.media_type
            """,
            (
                track["video_id"],
                track["title"],
                track["artist"],
                track["thumbnail"],
                track["duration"],
                track.get("media_type", "music"),
                added_at,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT video_id, title, artist, thumbnail, duration, media_type, added_at "
            "FROM liked_tracks WHERE video_id = ?",
            (track["video_id"],),
        ).fetchone()
        return dict(row)


def remove_like(video_id: str) -> bool:
    with db_session() as conn:
        cur = conn.execute("DELETE FROM liked_tracks WHERE video_id = ?", (video_id,))
        conn.commit()
        return cur.rowcount > 0


# --- Playlists CRUD ---

def get_playlists() -> List[Dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT p.id, p.name, p.created_at, COUNT(pt.video_id) AS track_count
            FROM playlists p
            LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
            GROUP BY p.id
            ORDER BY p.created_at DESC
            """
        ).fetchall()
        return [dict(row) for row in rows]


def create_playlist(name: str) -> Dict[str, Any]:
    created_at = _utc_now_iso()
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO playlists (name, created_at) VALUES (?, ?)",
            (name.strip(), created_at),
        )
        conn.commit()
        playlist_id = cur.lastrowid
        return {
            "id": playlist_id,
            "name": name.strip(),
            "created_at": created_at,
            "track_count": 0,
        }


def delete_playlist(playlist_id: int) -> bool:
    with db_session() as conn:
        cur = conn.execute("DELETE FROM playlists WHERE id = ?", (playlist_id,))
        conn.commit()
        return cur.rowcount > 0


def get_playlist_with_tracks(playlist_id: int) -> Optional[Dict[str, Any]]:
    with db_session() as conn:
        playlist_row = conn.execute(
            "SELECT id, name, created_at FROM playlists WHERE id = ?",
            (playlist_id,),
        ).fetchone()
        if playlist_row is None:
            return None
        track_rows = conn.execute(
            """
            SELECT playlist_id, video_id, title, artist, thumbnail, duration, media_type, added_at
            FROM playlist_tracks
            WHERE playlist_id = ?
            ORDER BY added_at DESC
            """,
            (playlist_id,),
        ).fetchall()
        playlist = dict(playlist_row)
        playlist["tracks"] = [dict(row) for row in track_rows]
        playlist["track_count"] = len(playlist["tracks"])
        return playlist


def add_track_to_playlist(playlist_id: int, track: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    added_at = _utc_now_iso()
    with db_session() as conn:
        exists = conn.execute("SELECT 1 FROM playlists WHERE id = ?", (playlist_id,)).fetchone()
        if exists is None:
            return None
        conn.execute(
            """
            INSERT INTO playlist_tracks (playlist_id, video_id, title, artist, thumbnail, duration, media_type, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(playlist_id, video_id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                thumbnail = excluded.thumbnail,
                duration = excluded.duration,
                media_type = excluded.media_type
            """,
            (
                playlist_id,
                track["video_id"],
                track["title"],
                track["artist"],
                track["thumbnail"],
                track["duration"],
                track.get("media_type", "music"),
                added_at,
            ),
        )
        conn.commit()
        row = conn.execute(
            """
            SELECT playlist_id, video_id, title, artist, thumbnail, duration, media_type, added_at
            FROM playlist_tracks
            WHERE playlist_id = ? AND video_id = ?
            """,
            (playlist_id, track["video_id"]),
        ).fetchone()
        return dict(row)


def remove_track_from_playlist(playlist_id: int, video_id: str) -> bool:
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ? AND video_id = ?",
            (playlist_id, video_id),
        )
        conn.commit()
        return cur.rowcount > 0
