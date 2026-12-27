import Dexie, { type Table } from "dexie";
import { formatMonthKey } from "./listening-stats";
import type { OutboxStore, SyncOutboxRecord } from "./offline-outbox";
import type { PlayHistoryEvent, Track, TrackSource } from "./types";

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
  accountUid?: string;
  cloudPlaylistId?: string;
  folderId?: string;
  excludeFromTaste?: boolean;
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
  order?: number;
  accountUid?: string;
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
  artworkMimeType?: string;
  sizeBytes: number;
  downloadedAt: number;
}

export interface OfflineMetaRecord {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  sizeBytes: number;
  downloadedAt: number;
  /** Saavn has nothing better than what is saved. */
  bestAudio?: boolean;
}

export interface PlaybackSessionRecord {
  key: string; // "last"
  queue: Track[];
  queueIndex: number;
  position: number;
  shuffle: boolean;
  repeatMode: "off" | "all" | "one";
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

export interface RecentlyPlayedRecord {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  playedAt: number;
}

export interface LyricsCacheRecord {
  trackId: string;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  instrumental?: boolean;
  translatedLyrics?: string | null;
  translationLang?: string;
  updatedAt: number;
}

export interface StreamCacheRecord {
  trackId: string;
  audioBlob: Blob;
  mimeType: string;
  sizeBytes: number;
  lastPlayedAt: number;
}

class PulseDatabase extends Dexie {
  likedTracks!: Table<LikedTrackRecord, string>;
  playlists!: Table<PlaylistRecord, number>;
  playlistTracks!: Table<PlaylistTrackRecord, number>;
  offlineDownloads!: Table<OfflineDownloadRecord, string>;
  offlineMeta!: Table<OfflineMetaRecord, string>;
  playbackSession!: Table<PlaybackSessionRecord, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  deezerResolved!: Table<DeezerResolvedRecord, string>;
  homeCache!: Table<HomeCacheRecord, string>;
  recentlyPlayed!: Table<RecentlyPlayedRecord, string>;
  lyricsCache!: Table<LyricsCacheRecord, string>;
  streamCache!: Table<StreamCacheRecord, string>;
  syncOutbox!: Table<SyncOutboxRecord, number>;
  playHistory!: Table<PlayHistoryEvent, number>;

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
    this.version(5).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
      recentlyPlayed: "id, playedAt",
    });
    this.version(6).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
      recentlyPlayed: "id, playedAt",
      lyricsCache: "trackId, updatedAt",
    });
    this.version(7)
      .stores({
        likedTracks: "id, source, addedAt",
        playlists: "++id, name, createdAt",
        playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
        offlineDownloads: "id, source, downloadedAt",
        offlineMeta: "id, downloadedAt",
        playbackSession: "key, updatedAt",
        syncMeta: "key, updatedAt",
        deezerResolved: "deezerId, resolvedAt",
        homeCache: "key, updatedAt",
        recentlyPlayed: "id, playedAt",
        lyricsCache: "trackId, updatedAt",
      })
      .upgrade(async (tx) => {
        const metaTable = tx.table<OfflineMetaRecord, string>("offlineMeta");
        await tx
          .table<OfflineDownloadRecord, string>("offlineDownloads")
          .each(async (rec) => {
            await metaTable.put({
              id: rec.id,
              source: rec.source,
              title: rec.title,
              artist: rec.artist,
              album: rec.album,
              image: rec.image,
              duration: rec.duration,
              sizeBytes: rec.sizeBytes,
              downloadedAt: rec.downloadedAt,
            });
          });
      });
    this.version(8).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      offlineMeta: "id, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
      recentlyPlayed: "id, playedAt",
      lyricsCache: "trackId, updatedAt",
      streamCache: "trackId, lastPlayedAt",
    });
    this.version(9).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      offlineMeta: "id, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
      recentlyPlayed: "id, playedAt",
      lyricsCache: "trackId, updatedAt",
      streamCache: "trackId, lastPlayedAt",
      syncOutbox: "++id, uid, op, createdAt",
      playHistory: "++id, trackId, playedAt, monthKey",
    });
    this.version(10).stores({
      likedTracks: "id, source, addedAt",
      playlists: "++id, name, createdAt",
      playlistTracks: "++entryId, playlistId, id, [playlistId+id], addedAt",
      offlineDownloads: "id, source, downloadedAt",
      offlineMeta: "id, downloadedAt",
      playbackSession: "key, updatedAt",
      syncMeta: "key, updatedAt",
      deezerResolved: "deezerId, resolvedAt",
      homeCache: "key, updatedAt",
      recentlyPlayed: "id, playedAt",
      lyricsCache: "trackId, updatedAt",
      streamCache: "trackId, lastPlayedAt",
      syncOutbox: "++id, uid, op, createdAt",
      playHistory: "++id, trackId, playedAt, monthKey",
    });
  }
}

export const dexieOutboxStore: OutboxStore = {
  async add(record) {
    return db.syncOutbox.add(record);
  },
  async listByUid(uid) {
    return db.syncOutbox.where("uid").equals(uid).toArray();
  },
  async remove(id) {
    await db.syncOutbox.delete(id);
  },
  async updateAttempt(id, attempts, lastError) {
    await db.syncOutbox.update(id, { attempts, lastError });
  },
};

export async function recordPlayHistoryEvent(
  track: Track,
  playedAt = Date.now()
): Promise<PlayHistoryEvent | null> {
  if (!track.id || track.id.startsWith("dz:")) return null;
  const event: PlayHistoryEvent = {
    trackId: track.id,
    source: track.source,
    title: track.title,
    artist: track.artist,
    album: track.album,
    image: track.image,
    duration: track.duration,
    playedAt,
    monthKey: formatMonthKey(playedAt),
  };
  await db.playHistory.add(event);
  return event;
}

export async function recordRecentlyPlayed(track: Track): Promise<void> {
  if (!track.id || track.id.startsWith("dz:")) return;
  await db.recentlyPlayed.put({
    id: track.id,
    source: track.source,
    title: track.title,
    artist: track.artist,
    album: track.album,
    image: track.image,
    duration: track.duration,
    playedAt: Date.now(),
  });
  const count = await db.recentlyPlayed.count();
  if (count > 30) {
    const oldest = await db.recentlyPlayed
      .orderBy("playedAt")
      .limit(count - 30)
      .toArray();
    await db.recentlyPlayed.bulkDelete(oldest.map((r) => r.id));
  }
}

export const db = new PulseDatabase();

export async function cacheCloudPlaylistInDexie(
  accountUid: string,
  playlist: { id: string; name: string; createdAt: number },
  tracks: Array<
    Omit<PlaylistTrackRecord, "playlistId" | "entryId" | "accountUid">
  >
): Promise<void> {
  const mappingKey = `cloud_playlist:${accountUid}:${playlist.id}`;
  await db.transaction(
    "rw",
    db.playlists,
    db.playlistTracks,
    db.syncMeta,
    async () => {
      const mapping = await db.syncMeta.get(mappingKey);
      const localIdFromMapping = mapping ? Number(mapping.value) : NaN;
      const localPlaylist =
        Number.isSafeInteger(localIdFromMapping) && localIdFromMapping > 0
          ? await db.playlists.get(localIdFromMapping)
          : undefined;
      let localId = localIdFromMapping;

      if (
        !localPlaylist ||
        localPlaylist.accountUid !== accountUid ||
        localPlaylist.cloudPlaylistId !== playlist.id
      ) {
        localId = Number(
          await db.playlists.add({
            name: playlist.name,
            createdAt: playlist.createdAt,
            accountUid,
            cloudPlaylistId: playlist.id,
          })
        );
      } else {
        await db.playlists.update(localId, {
          name: playlist.name,
          createdAt: playlist.createdAt,
        });
      }

      await db.playlistTracks.where("playlistId").equals(localId).delete();
      if (tracks.length > 0) {
        await db.playlistTracks.bulkAdd(
          tracks.map((track) => ({
            ...track,
            playlistId: localId,
            accountUid,
          }))
        );
      }
      await db.syncMeta.put({
        key: mappingKey,
        value: String(localId),
        updatedAt: Date.now(),
      });
    }
  );
}

export async function putAccountOwnedCloudPlaylistInDexie(
  accountUid: string,
  playlist: { id: string; name: string; createdAt: number },
  tracks: Array<
    Omit<PlaylistTrackRecord, "playlistId" | "entryId" | "accountUid">
  >
): Promise<number> {
  const mappingKey = `cloud_playlist:${accountUid}:${playlist.id}`;
  return db.transaction(
    "rw",
    db.playlists,
    db.playlistTracks,
    db.syncMeta,
    async () => {
      const mapping = await db.syncMeta.get(mappingKey);
      const mappedId = mapping ? Number(mapping.value) : NaN;
      const mappedPlaylist =
        Number.isSafeInteger(mappedId) && mappedId > 0
          ? await db.playlists.get(mappedId)
          : undefined;
      const existing =
        mappedPlaylist?.accountUid === accountUid &&
        mappedPlaylist.cloudPlaylistId === playlist.id
          ? mappedPlaylist
          : await db.playlists
              .filter(
                (record) =>
                  record.accountUid === accountUid &&
                  record.cloudPlaylistId === playlist.id
              )
              .first();
      const localId = await db.playlists.put({
        ...(existing?.id !== undefined ? { id: existing.id } : {}),
        name: playlist.name,
        createdAt: playlist.createdAt,
        accountUid,
        cloudPlaylistId: playlist.id,
      });

      await db.playlistTracks.where("playlistId").equals(localId).delete();
      if (tracks.length > 0) {
        await db.playlistTracks.bulkAdd(
          tracks.map((track) => ({
            ...track,
            playlistId: localId,
            accountUid,
          }))
        );
      }
      await db.syncMeta.put({
        key: mappingKey,
        value: String(localId),
        updatedAt: Date.now(),
      });
      return localId;
    }
  );
}

export async function updateCloudPlaylistTracksInDexie(
  accountUid: string,
  cloudPlaylistId: string,
  tracks: Array<
    Omit<PlaylistTrackRecord, "playlistId" | "entryId" | "accountUid">
  >
): Promise<void> {
  const mappingKey = `cloud_playlist:${accountUid}:${cloudPlaylistId}`;
  await db.transaction(
    "rw",
    db.playlists,
    db.playlistTracks,
    db.syncMeta,
    async () => {
      const mapping = await db.syncMeta.get(mappingKey);
      const mappedId = mapping ? Number(mapping.value) : NaN;
      const mappedPlaylist =
        Number.isSafeInteger(mappedId) && mappedId > 0
          ? await db.playlists.get(mappedId)
          : undefined;
      const existing =
        mappedPlaylist?.accountUid === accountUid &&
        mappedPlaylist.cloudPlaylistId === cloudPlaylistId
          ? mappedPlaylist
          : await db.playlists
              .filter(
                (record) =>
                  record.accountUid === accountUid &&
                  record.cloudPlaylistId === cloudPlaylistId
              )
              .first();
      if (!existing) return;
      const localId = existing.id!;
      await db.playlistTracks.where("playlistId").equals(localId).delete();
      if (tracks.length > 0) {
        await db.playlistTracks.bulkAdd(
          tracks.map((track) => ({
            ...track,
            playlistId: localId,
            accountUid,
          }))
        );
      }
      await db.syncMeta.put({
        key: mappingKey,
        value: String(localId),
        updatedAt: Date.now(),
      });
    }
  );
}

export async function getAccountOwnedPlaylistsFromDexie(
  accountUid: string
): Promise<
  Array<{
    id: string;
    name: string;
    createdAt: number;
    tracks: Array<Track & { addedAt?: number; order?: number }>;
  }>
> {
  const playlists = await db.playlists
    .filter((record) => record.accountUid === accountUid && Boolean(record.cloudPlaylistId))
    .toArray();
  const results: Array<{
    id: string;
    name: string;
    createdAt: number;
    tracks: Array<Track & { addedAt?: number; order?: number }>;
  }> = [];
  for (const pl of playlists) {
    if (pl.id === undefined || !pl.cloudPlaylistId) continue;
    const rawTracks = await db.playlistTracks
      .where("playlistId")
      .equals(pl.id)
      .toArray();
    rawTracks.sort((a, b) => {
      if (typeof a.order === "number" && typeof b.order === "number") {
        return a.order - b.order;
      }
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
    results.push({
      id: pl.cloudPlaylistId,
      name: pl.name,
      createdAt: pl.createdAt,
      tracks: rawTracks.map((t) => ({
        ...toTrack(t),
        addedAt: t.addedAt,
        order: t.order,
      })),
    });
  }
  return results;
}

export async function deleteAccountOwnedCloudPlaylistFromDexie(
  accountUid: string,
  cloudPlaylistId: string
): Promise<void> {
  const mappingKey = `cloud_playlist:${accountUid}:${cloudPlaylistId}`;
  await db.transaction(
    "rw",
    db.playlists,
    db.playlistTracks,
    db.syncMeta,
    async () => {
      const matches = await db.playlists
        .filter(
          (record) =>
            record.accountUid === accountUid &&
            record.cloudPlaylistId === cloudPlaylistId
        )
        .toArray();
      for (const pl of matches) {
        if (pl.id === undefined) continue;
        await db.playlistTracks.where("playlistId").equals(pl.id).delete();
        await db.playlists.delete(pl.id);
      }
      await db.syncMeta.delete(mappingKey);
    }
  );
}

export function toTrack(
  rec: Pick<
    LikedTrackRecord | PlaylistTrackRecord | OfflineDownloadRecord | OfflineMetaRecord,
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
