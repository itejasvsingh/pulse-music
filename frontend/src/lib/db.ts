import Dexie, { type Table } from "dexie";
import type { Track, TrackSource } from "./types";

export interface LikedTrackRecord {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  addedAt: number;
}

export interface PlaylistRecord {
  id?: number;
  name: string;
  createdAt: number;
}

export interface PlaylistTrackRecord {
  entryId?: number;
  playlistId: number;
  id: string; // track id
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  addedAt: number;
}

export interface OfflineDownloadRecord {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  audioBlob: Blob;
  artworkBlob: Blob | null;
  sizeBytes: number;
  downloadedAt: number;
}

export interface PlaybackSessionRecord {
  key: string; // "last"
  queue: Track[];
  queueIndex: number;
  position: number;
  shuffle: boolean;
  repeatMode: "off" | "all" | "one";
  saavnQuality: "160kbps" | "320kbps";
  updatedAt: number;
}

export interface SyncMetaRecord {
  key: string; // e.g. "merged:<uid>"
  value: string;
  updatedAt: number;
}

export interface DeezerResolvedRecord {
  deezerId: string;
  track: Track;
  resolvedAt: number;
}

export interface HomeCacheRecord {
  key: string; // "home"
  data: unknown;
  updatedAt: number;
}

class PulseDatabase extends Dexie {
  likedTracks!: Table<LikedTrackRecord, string>;
  playlists!: Table<PlaylistRecord, number>;
  playlistTracks!: Table<PlaylistTrackRecord, number>;
  offlineDownloads!: Table<OfflineDownloadRecord, string>;
  playbackSession!: Table<PlaybackSessionRecord, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  deezerResolved!: Table<DeezerResolvedRecord, string>;
  homeCache!: Table<HomeCacheRecord, string>;

  constructor() {
    super("pulse_music_db");
    this.version(1).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
    });
    this.version(2).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      playbackSession: "key, updatedAt",
    });
    this.version(3).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
    });
    this.version(4).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
    });
  }
}

export const db = new PulseDatabase();

export function toTrack(
  rec: Pick<
    LikedTrackRecord | PlaylistTrackRecord | OfflineDownloadRecord,
    "id" | "source" | "title" | "artist" | "album" | "image" | "duration"
  >
): Track {
  return {
    id: rec.id,
    source: rec.source,
    title: rec.title,
    artist: rec.artist,
    album: rec.album,
    image: rec.image,
    duration: rec.duration,
  };
}
