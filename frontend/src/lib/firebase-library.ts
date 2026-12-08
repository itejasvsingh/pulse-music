import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  writeBatch,
} from "firebase/firestore";
import {
  filterOutRemovedTracks,
  findExistingCloudPlaylistId,
  getNonTargetSeededPlaylistIdsToRemove,
  normalizePlaylistKey,
} from "./account-seed";
import {
  BATCH_OPS_LIMIT,
  commitBatchWithTimeout,
  verifyServerPlaylistSync,
} from "./cloud-sync-verify";
import { db } from "./db";
import {
  ensureFirebase,
  formatFirebaseError,
  stripUndefinedFields,
  trackFields,
  type CloudDownloadManifest,
  type CloudLikedTrack,
  type CloudPlaylist,
  type CloudPlaylistSnapshot,
  type CloudPlaylistTrack,
  type CloudPlaylistTrackReplacement,
} from "./firebase-core";
import type { Track } from "./types";

export async function cleanupProbePlaylist(uid: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  try {
    const snap = await getDocs(
      collection(fb.firestore, "users", uid, "playlists")
    );
    const probeIds = snap.docs
      .filter((d) => {
        const name = String((d.data() as { name?: unknown }).name || "");
        return d.id === "_probe" || name.trim() === "Pulse Sync Probe";
      })
      .map((d) => d.id);
    for (const id of probeIds) {
      await deleteCloudPlaylist(uid, id);
    }
  } catch (err) {
    const { code, message } = formatFirebaseError(err);
    console.warn(
      `[Pulse Firebase] Failed to clean up probe playlist for uid=${uid}: code=${code} message=${message}`
    );
  }
}

export async function probeCloudPlaylistWrite(
  uid: string
): Promise<{ ok: boolean; detail: string }> {
  const fb = ensureFirebase();
  if (!fb) {
    return { ok: false, detail: "Firebase is not configured" };
  }
  const probeRef = doc(fb.firestore, "users", uid, "playlists", "_probe");
  const payload = stripUndefinedFields({
    name: "Pulse Sync Probe",
    createdAt: Date.now(),
  });
  try {
    await commitBatchWithTimeout({
      playlistName: "_probe",
      batchIndex: 1,
      totalBatches: 1,
      opCount: 1,
      commit: () => setDoc(probeRef, payload),
    });
    const snap = await getDocFromServer(probeRef);
    const exists = snap.exists();
    console.info(
      `[Pulse Firebase] Cloud write probe succeeded for uid=${uid} (exists=${exists})`
    );
    return {
      ok: exists,
      detail: exists
        ? "Cloud write OK (verified on server)"
        : "Probe doc missing on server after write",
    };
  } catch (err) {
    const { code, message } = formatFirebaseError(err);
    console.error(
      `[Pulse Firebase] Cloud write probe failed for uid=${uid}: code=${code} message=${message}`,
      err
    );
    return {
      ok: false,
      detail: code !== "unknown" ? `${code}: ${message}` : message,
    };
  }
}

/**
 * On first sign-in for a given uid, merge local Dexie likes, playlists, and
 * downloads manifest into Firestore using writeBatch (never overwriting existing
 * cloud docs), record merged state in IndexedDB, and clear local likes/playlists.
 */
export async function mergeLocalLibraryToFirestore(uid: string): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  const { firestore } = fb;

  const metaKey = `merged:${uid}`;
  const alreadyMerged = await db.syncMeta.get(metaKey);
  if (alreadyMerged) return false;

  const [localLikes, allLocalPlaylists, allLocalPlaylistTracks, localDownloads] =
    await Promise.all([
      db.likedTracks.toArray(),
      db.playlists.toArray(),
      db.playlistTracks.toArray(),
      db.offlineMeta.toArray(),
    ]);
  const localPlaylists = allLocalPlaylists.filter(
    (playlist) => !playlist.accountUid || playlist.accountUid === uid
  );
  const localPlaylistIds = new Set(
    localPlaylists.flatMap((playlist) =>
      playlist.id == null ? [] : [playlist.id]
    )
  );
  const localPlaylistTracks = allLocalPlaylistTracks.filter(
    (track) =>
      localPlaylistIds.has(track.playlistId) &&
      (!track.accountUid || track.accountUid === uid)
  );

  if (
    localLikes.length === 0 &&
    localPlaylists.length === 0 &&
    localDownloads.length === 0
  ) {
    await db.syncMeta.put({
      key: metaKey,
      value: "1",
      updatedAt: Date.now(),
    });
    return false;
  }

  const [existingLikesSnap, existingPlaylistsSnap, existingDownloadsSnap] =
    await Promise.all([
      getDocs(collection(firestore, "users", uid, "likes")),
      getDocs(collection(firestore, "users", uid, "playlists")),
      getDocs(collection(firestore, "users", uid, "downloads")),
    ]);

  const existingLikeIds = new Set(existingLikesSnap.docs.map((d) => d.id));
  const existingPlaylistIds = new Set(
    existingPlaylistsSnap.docs.map((d) => d.id)
  );
  const existingPlaylistsList = existingPlaylistsSnap.docs.map((d) => ({
    id: d.id,
    name: String((d.data() as { name?: unknown }).name || ""),
  }));
  const existingDownloadIds = new Set(
    existingDownloadsSnap.docs.map((d) => d.id)
  );

  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];

  for (const like of localLikes) {
    if (existingLikeIds.has(like.id)) continue;
    const ref = doc(firestore, "users", uid, "likes", like.id);
    ops.push((b) =>
      b.set(ref, {
        ...trackFields(like),
        addedAt: like.addedAt || Date.now(),
      })
    );
  }

  for (const pl of localPlaylists) {
    if (pl.id == null) continue;
    const matchedCloudId = findExistingCloudPlaylistId(
      existingPlaylistsList,
      `local-${pl.id}`,
      pl.name
    );
    const cloudPlId = matchedCloudId ?? `local-${pl.id}`;
    if (!existingPlaylistIds.has(cloudPlId)) {
      const plRef = doc(firestore, "users", uid, "playlists", cloudPlId);
      ops.push((b) =>
        b.set(plRef, {
          name: pl.name,
          createdAt: pl.createdAt || Date.now(),
        })
      );
      existingPlaylistIds.add(cloudPlId);
      existingPlaylistsList.push({ id: cloudPlId, name: pl.name });
    }

    const tracks = localPlaylistTracks.filter((t) => t.playlistId === pl.id);
    for (const t of tracks) {
      const tRef = doc(
        firestore,
        "users",
        uid,
        "playlists",
        cloudPlId,
        "tracks",
        t.id
      );
      ops.push((b) =>
        b.set(tRef, {
          ...trackFields(t),
          addedAt: t.addedAt || Date.now(),
        })
      );
    }
  }

  for (const dl of localDownloads) {
    if (existingDownloadIds.has(dl.id)) continue;
    const dRef = doc(firestore, "users", uid, "downloads", dl.id);
    ops.push((b) =>
      b.set(dRef, {
        ...trackFields(dl),
        downloadedAt: dl.downloadedAt || Date.now(),
      })
    );
  }

  // Commit in chunks of 450 operations (Firestore limit is 500)
  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(firestore);
    for (const apply of ops.slice(i, i + 450)) {
      apply(batch);
    }
    await batch.commit();
  }

  await db.syncMeta.put({
    key: metaKey,
    value: "1",
    updatedAt: Date.now(),
  });

  // Clear local likes and playlists after successful merge so cloud deletes stay deleted
  await db.transaction(
    "rw",
    db.likedTracks,
    db.playlists,
    db.playlistTracks,
    async () => {
      await db.likedTracks.clear();
      const mergedPlaylistIds = localPlaylists.flatMap((playlist) =>
        playlist.id == null ? [] : [playlist.id]
      );
      if (mergedPlaylistIds.length > 0) {
        await db.playlistTracks
          .where("playlistId")
          .anyOf(mergedPlaylistIds)
          .delete();
        await db.playlists.bulkDelete(mergedPlaylistIds);
      }
    }
  );

  return ops.length > 0;
}

export function subscribeCloudLikes(
  uid: string,
  cb: (likes: CloudLikedTrack[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const q = query(
    collection(fb.firestore, "users", uid, "likes"),
    orderBy("addedAt", "desc")
  );
  return onSnapshot(q, (snap) => {
    const list: CloudLikedTrack[] = snap.docs.map((d) => {
      const data = d.data() as CloudLikedTrack;
      return { ...data, id: d.id };
    });
    cb(list);
  });
}

export function subscribeCloudPlaylists(
  uid: string,
  cb: (playlists: CloudPlaylist[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const q = query(
    collection(fb.firestore, "users", uid, "playlists"),
    orderBy("createdAt", "desc")
  );
  return onSnapshot(q, (snap) => {
    const list: CloudPlaylist[] = snap.docs.map((d) => {
      const data = d.data() as {
        name: string;
        createdAt: number;
        folderId?: string;
        excludeFromTaste?: boolean;
      };
      return {
        id: d.id,
        name: data.name,
        createdAt: data.createdAt,
        ...(typeof data.folderId === "string" && data.folderId
          ? { folderId: data.folderId }
          : {}),
        ...(typeof data.excludeFromTaste === "boolean"
          ? { excludeFromTaste: data.excludeFromTaste }
          : {}),
      };
    });
    cb(list);
  });
}

export function subscribeCloudPlaylistTracks(
  uid: string,
  playlistId: string,
  cb: (tracks: CloudPlaylistTrack[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const q = query(
    collection(fb.firestore, "users", uid, "playlists", playlistId, "tracks"),
    orderBy("addedAt", "desc")
  );
  return onSnapshot(q, (snap) => {
    const list: CloudPlaylistTrack[] = snap.docs
      .map((d) => {
        const data = d.data() as CloudLikedTrack & { order?: number };
        return { ...data, id: d.id, playlistId };
      })
      .sort((a, b) => {
        if (typeof a.order === "number" && typeof b.order === "number") {
          return a.order - b.order;
        }
        if (typeof a.order === "number") return -1;
        if (typeof b.order === "number") return 1;
        return (b.addedAt || 0) - (a.addedAt || 0);
      });
    cb(list);
  });
}

export async function getCloudPlaylistSnapshot(
  uid: string
): Promise<CloudPlaylistSnapshot[]> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const playlistsSnap = await getDocs(
    collection(fb.firestore, "users", uid, "playlists")
  );
  return Promise.all(
    playlistsSnap.docs.map(async (playlistDoc) => {
      const data = playlistDoc.data() as { name?: unknown; createdAt?: unknown };
      const tracksSnap = await getDocs(
        collection(
          fb.firestore,
          "users",
          uid,
          "playlists",
          playlistDoc.id,
          "tracks"
        )
      );
      const tracks = tracksSnap.docs
        .map((trackDoc) => {
          const track = trackDoc.data() as CloudPlaylistTrack;
          return {
            ...track,
            id: trackDoc.id,
            playlistId: playlistDoc.id,
          };
        })
        .sort((a, b) => {
          if (typeof a.order === "number" && typeof b.order === "number") {
            return a.order - b.order;
          }
          if (typeof a.order === "number") return -1;
          if (typeof b.order === "number") return 1;
          return (b.addedAt || 0) - (a.addedAt || 0);
        });

      return {
        id: playlistDoc.id,
        name: typeof data.name === "string" ? data.name : "Untitled playlist",
        createdAt:
          typeof data.createdAt === "number" ? data.createdAt : 0,
        tracks,
      };
    })
  );
}

export async function replaceCloudPlaylistTracks(
  uid: string,
  replacements: CloudPlaylistTrackReplacement[]
): Promise<void> {
  if (replacements.length === 0) return;
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const replacementIds = new Set<string>();
  for (const replacement of replacements) {
    const key = `${replacement.playlistId}:${replacement.track.id}`;
    if (replacementIds.has(key)) {
      throw new Error("Duplicate Saavn track replacement in a playlist");
    }
    replacementIds.add(key);
  }

  for (let offset = 0; offset < replacements.length; offset += 225) {
    const batch = writeBatch(fb.firestore);
    for (const replacement of replacements.slice(offset, offset + 225)) {
      const playlistRef = collection(
        fb.firestore,
        "users",
        uid,
        "playlists",
        replacement.playlistId,
        "tracks"
      );
      const oldRef = doc(playlistRef, replacement.oldTrackId);
      const newRef = doc(playlistRef, replacement.track.id);
      if (replacement.oldTrackId !== replacement.track.id) {
        batch.delete(oldRef);
      }
      batch.set(newRef, {
        ...trackFields(replacement.track),
        addedAt: replacement.track.addedAt ?? Date.now(),
        ...(typeof replacement.track.order === "number"
          ? { order: replacement.track.order }
          : {}),
      });
    }
    await batch.commit();
  }
}

export async function replaceCloudPlaylistContents(
  uid: string,
  playlist: {
    id: string;
    name: string;
    createdAt: number;
    tracks: Array<Track & { addedAt?: number; order?: number }>;
  }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  if (!playlist.id.trim()) throw new Error("Cloud playlist ID is required");

  const playlistRef = doc(
    fb.firestore,
    "users",
    uid,
    "playlists",
    playlist.id
  );
  const tracksRef = collection(
    fb.firestore,
    "users",
    uid,
    "playlists",
    playlist.id,
    "tracks"
  );
  const existingTracks = await getDocs(tracksRef);
  const finalIds = new Set<string>();
  const safeCreatedAt =
    typeof playlist.createdAt === "number" && playlist.createdAt > 0
      ? playlist.createdAt
      : Date.now();
  const existingPlaylistSnap = await getDoc(playlistRef);
  const serializedTracks = playlist.tracks.map((track, order) =>
    stripUndefinedFields({
      ...trackFields(track),
      addedAt:
        typeof track.addedAt === "number" && track.addedAt > 0
          ? track.addedAt
          : Date.now() + order,
      order,
    })
  );
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  if (!existingPlaylistSnap.exists()) {
    ops.push((batch) =>
      batch.set(
        playlistRef,
        stripUndefinedFields({
          name: playlist.name.trim().slice(0, 200) || "Untitled playlist",
          createdAt: safeCreatedAt,
        })
      )
    );
  }

  playlist.tracks.forEach((track, order) => {
    if (!track.id || finalIds.has(track.id)) {
      throw new Error(`Duplicate track ID in playlist "${playlist.name}"`);
    }
    finalIds.add(track.id);
    const trackRef = doc(tracksRef, track.id);
    ops.push((batch) => batch.set(trackRef, serializedTracks[order]));
  });

  for (const trackDoc of existingTracks.docs) {
    if (!finalIds.has(trackDoc.id)) {
      ops.push((batch) => batch.delete(trackDoc.ref));
    }
  }

  try {
    const totalBatches = Math.max(1, Math.ceil(ops.length / BATCH_OPS_LIMIT));
    for (let offset = 0; offset < ops.length; offset += BATCH_OPS_LIMIT) {
      const batchIndex = Math.floor(offset / BATCH_OPS_LIMIT) + 1;
      const slice = ops.slice(offset, offset + BATCH_OPS_LIMIT);
      const batch = writeBatch(fb.firestore);
      for (const apply of slice) {
        apply(batch);
      }
      await commitBatchWithTimeout({
        playlistName: playlist.name,
        batchIndex,
        totalBatches,
        opCount: slice.length,
        commit: () => batch.commit(),
      });
    }
    await verifyServerPlaylistSync({
      playlistName: playlist.name,
      expectedCount: playlist.tracks.length,
      waitForPendingWrites: () => waitForPendingWrites(fb.firestore),
      getServerTrackCount: async () => (await getDocsFromServer(tracksRef)).size,
    });
    console.info(
      `[Pulse Firebase] Synced ${playlist.name} (${playlist.tracks.length} tracks)`
    );
  } catch (err) {
    const { code, message } = formatFirebaseError(err);
    console.error(
      `[Pulse Firebase] Failed to replace playlist "${playlist.name}" (${playlist.id}) for uid=${uid}: code=${code} message=${message}`,
      err
    );
    throw err;
  }
}


export async function toggleCloudLike(
  uid: string,
  track: Track,
  currentlyLiked: boolean
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const ref = doc(fb.firestore, "users", uid, "likes", track.id);
  if (currentlyLiked) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, { ...trackFields(track), addedAt: Date.now() });
  }
}

export async function upsertSeededCloudPlaylist(
  uid: string,
  playlistKey: string,
  name: string,
  tracks: Track[],
  excludedTrackIds: Set<string> = new Set()
): Promise<string | null> {
  const fb = ensureFirebase();
  const eligibleTracks = filterOutRemovedTracks(tracks, excludedTrackIds);
  if (!fb || eligibleTracks.length === 0) return null;
  const { firestore } = fb;

  const existingSnap = await getDocs(
    collection(firestore, "users", uid, "playlists")
  );
  const existingList = existingSnap.docs.map((d) => ({
    id: d.id,
    name: String((d.data() as { name?: unknown }).name || ""),
  }));

  const existingId = findExistingCloudPlaylistId(
    existingList,
    playlistKey,
    name
  );
  const targetId =
    existingId ?? (normalizePlaylistKey(playlistKey) || `seed-${Date.now()}`);
  const now = Date.now();
  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];

  const existingTrackIds = new Set<string>();
  if (existingId) {
    const existingTracksSnap = await getDocs(
      collection(firestore, "users", uid, "playlists", existingId, "tracks")
    );
    for (const d of existingTracksSnap.docs) {
      existingTrackIds.add(d.id);
    }
  } else {
    ops.push((b) =>
      b.set(
        doc(firestore, "users", uid, "playlists", targetId),
        stripUndefinedFields({
          name: name.trim().slice(0, 200) || "Untitled playlist",
          createdAt: now,
        })
      )
    );
  }

  eligibleTracks.forEach((t, idx) => {
    if (existingTrackIds.has(t.id)) return;
    existingTrackIds.add(t.id);
    const tRef = doc(firestore, "users", uid, "playlists", targetId, "tracks", t.id);
    ops.push((b) =>
      b.set(
        tRef,
        stripUndefinedFields({
          ...trackFields(t),
          addedAt: now + idx,
          order: idx,
        })
      )
    );
  });

  if (ops.length === 0) {
    return targetId;
  }

  try {
    const totalBatches = Math.max(1, Math.ceil(ops.length / BATCH_OPS_LIMIT));
    for (let i = 0; i < ops.length; i += BATCH_OPS_LIMIT) {
      const batchIndex = Math.floor(i / BATCH_OPS_LIMIT) + 1;
      const slice = ops.slice(i, i + BATCH_OPS_LIMIT);
      const batch = writeBatch(firestore);
      for (const apply of slice) {
        apply(batch);
      }
      await commitBatchWithTimeout({
        playlistName: name,
        batchIndex,
        totalBatches,
        opCount: slice.length,
        commit: () => batch.commit(),
      });
    }
    await verifyServerPlaylistSync({
      playlistName: name,
      expectedCount: existingTrackIds.size,
      waitForPendingWrites: () => waitForPendingWrites(firestore),
      getServerTrackCount: async () =>
        (
          await getDocsFromServer(
            collection(firestore, "users", uid, "playlists", targetId, "tracks")
          )
        ).size,
    });
    console.info(
      `[Pulse Firebase] Synced ${name} (${existingTrackIds.size} tracks)`
    );
  } catch (err) {
    const { code, message } = formatFirebaseError(err);
    console.error(
      `[Pulse Firebase] Failed to upsert seeded playlist "${name}" (${targetId}) for uid=${uid}: code=${code} message=${message}`,
      err
    );
    throw err;
  }

  return targetId;
}

export async function removeSeededPlaylistsForNonTargetAccount(
  uid: string
): Promise<string[]> {
  const fb = ensureFirebase();
  if (!fb) return [];
  const snap = await getDocs(
    collection(fb.firestore, "users", uid, "playlists")
  );
  const toRemove = getNonTargetSeededPlaylistIdsToRemove(
    snap.docs.map((d) => ({ id: d.id })),
    false
  );
  for (const id of toRemove) {
    await deleteCloudPlaylist(uid, id);
  }
  return toRemove;
}

export async function createCloudPlaylist(
  uid: string,
  name: string
): Promise<string> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `pl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(
      doc(fb.firestore, "users", uid, "playlists", id),
      stripUndefinedFields({
        name: name.trim(),
        createdAt: Date.now(),
      })
    );
  } catch (err) {
    console.error(
      `[Pulse Firebase] Failed to create playlist "${name}" (${id}) for uid=${uid}:`,
      err
    );
    throw err;
  }
  return id;
}

export async function deleteCloudPlaylist(
  uid: string,
  playlistId: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const tracksSnap = await getDocs(
    collection(fb.firestore, "users", uid, "playlists", playlistId, "tracks")
  );
  const refs = [
    ...tracksSnap.docs.map((d) => d.ref),
    doc(fb.firestore, "users", uid, "playlists", playlistId),
  ];
  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(fb.firestore);
    for (const ref of refs.slice(i, i + 450)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

const SEEDED_DEDUPE_NAMES = new Set([
  "the one",
  "gym",
  "gym mix",
  "gym playlist",
  "spotify liked songs",
]);

const CANONICAL_SEED_IDS = new Set([
  "spotify_7m28QleWQtDVWWJ0t9QzRJ",
  "spotify_3iAkQBNdvmvmXJ5ppEoRYY",
  "spotify_liked_12052026",
]);

/**
 * Remove duplicate cloud playlists that share a seeded playlist name (e.g. 2x "The one"),
 * keeping the copy with the most Saavn-migrated tracks (then total tracks / canonical ID).
 */
export async function deduplicateSeededCloudPlaylists(
  uid: string
): Promise<Array<{ removedId: string; keptId: string; name: string }>> {
  const existing = await getCloudPlaylistSnapshot(uid);
  const byName = new Map<string, typeof existing>();
  for (const pl of existing) {
    const norm = pl.name.trim().toLowerCase();
    if (!SEEDED_DEDUPE_NAMES.has(norm)) continue;
    const list = byName.get(norm) ?? [];
    list.push(pl);
    byName.set(norm, list);
  }

  const removed: Array<{ removedId: string; keptId: string; name: string }> = [];
  for (const [, group] of byName) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort((a, b) => {
      const aSaavn = a.tracks.filter((t) => t.source === "saavn").length;
      const bSaavn = b.tracks.filter((t) => t.source === "saavn").length;
      if (bSaavn !== aSaavn) return bSaavn - aSaavn;
      if (b.tracks.length !== a.tracks.length) {
        return b.tracks.length - a.tracks.length;
      }
      const aCanon = CANONICAL_SEED_IDS.has(a.id) ? 1 : 0;
      const bCanon = CANONICAL_SEED_IDS.has(b.id) ? 1 : 0;
      if (bCanon !== aCanon) return bCanon - aCanon;
      return a.createdAt - b.createdAt;
    });
    const winner = sorted[0];
    for (const loser of sorted.slice(1)) {
      await deleteCloudPlaylist(uid, loser.id);
      removed.push({ removedId: loser.id, keptId: winner.id, name: winner.name });
    }
  }
  return removed;
}

export async function addCloudPlaylistTrack(
  uid: string,
  playlistId: string,
  track: Track,
  order?: number
): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  const ref = doc(
    fb.firestore,
    "users",
    uid,
    "playlists",
    playlistId,
    "tracks",
    track.id
  );
  // Atomic setDoc (works offline; track.id is doc id so duplicates are impossible)
  await setDoc(ref, {
    ...trackFields(track),
    addedAt: Date.now(),
    ...(typeof order === "number" ? { order } : {}),
  });
  return true;
}

export async function renameCloudPlaylist(
  uid: string,
  playlistId: string,
  newName: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await updateDoc(doc(fb.firestore, "users", uid, "playlists", playlistId), {
    name: newName.trim().slice(0, 200),
  });
}

export async function updateCloudPlaylistMeta(
  uid: string,
  playlistId: string,
  meta: { folderId?: string; excludeFromTaste?: boolean }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const payload: Record<string, unknown> = {};
  if (meta.folderId !== undefined) {
    payload.folderId = meta.folderId.slice(0, 100);
  }
  if (meta.excludeFromTaste !== undefined) {
    payload.excludeFromTaste = Boolean(meta.excludeFromTaste);
  }
  if (Object.keys(payload).length === 0) return;
  await updateDoc(
    doc(fb.firestore, "users", uid, "playlists", playlistId),
    payload
  );
}


export async function reorderCloudPlaylistTracks(
  uid: string,
  playlistId: string,
  orderedTrackIds: string[]
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  for (let i = 0; i < orderedTrackIds.length; i += 450) {
    const batch = writeBatch(fb.firestore);
    orderedTrackIds.slice(i, i + 450).forEach((trackId, offset) => {
      const ref = doc(
        fb.firestore,
        "users",
        uid,
        "playlists",
        playlistId,
        "tracks",
        trackId
      );
      batch.update(ref, { order: i + offset });
    });
    await batch.commit();
  }
}

export async function removeCloudPlaylistTrack(
  uid: string,
  playlistId: string,
  trackId: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(
    doc(fb.firestore, "users", uid, "playlists", playlistId, "tracks", trackId)
  );
}


export async function getCloudLibrarySnapshot(uid: string): Promise<{
  likes: CloudLikedTrack[];
  playlists: Array<CloudPlaylist & { tracks: CloudPlaylistTrack[] }>;
  downloadsManifest: CloudDownloadManifest[];
}> {
  const fb = ensureFirebase();
  if (!fb) return { likes: [], playlists: [], downloadsManifest: [] };
  const [likesSnap, playlistsSnap, downloadsSnap] = await Promise.all([
    getDocs(collection(fb.firestore, "users", uid, "likes")),
    getDocs(collection(fb.firestore, "users", uid, "playlists")),
    getDocs(collection(fb.firestore, "users", uid, "downloads")),
  ]);

  const likes = likesSnap.docs.map((d) => ({
    ...(d.data() as CloudLikedTrack),
    id: d.id,
  }));
  const downloadsManifest = downloadsSnap.docs.map((d) => ({
    ...(d.data() as CloudDownloadManifest),
    id: d.id,
  }));

  const playlists = await Promise.all(
    playlistsSnap.docs.map(async (plDoc) => {
      const plData = plDoc.data() as { name: string; createdAt: number };
      const tracksSnap = await getDocs(
        collection(fb.firestore, "users", uid, "playlists", plDoc.id, "tracks")
      );
      const tracks = tracksSnap.docs.map((td) => ({
        ...(td.data() as CloudLikedTrack),
        id: td.id,
        playlistId: plDoc.id,
      }));
      return {
        id: plDoc.id,
        name: plData.name,
        createdAt: plData.createdAt,
        tracks,
      };
    })
  );

  return { likes, playlists, downloadsManifest };
}

export async function importCloudLibrary(
  uid: string,
  payload: {
    likes: Track[];
    playlists: Array<{ id?: string; name: string; createdAt?: number; tracks: Track[] }>;
    downloadsManifest: Track[];
  }
): Promise<{ importedLikes: number; importedPlaylists: number }> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const { firestore } = fb;

  const [likesSnap, playlistsSnap, downloadsSnap] = await Promise.all([
    getDocs(collection(firestore, "users", uid, "likes")),
    getDocs(collection(firestore, "users", uid, "playlists")),
    getDocs(collection(firestore, "users", uid, "downloads")),
  ]);

  const existingLikes = new Set(likesSnap.docs.map((d) => d.id));
  const existingPlaylists = new Set(playlistsSnap.docs.map((d) => d.id));
  const existingDownloads = new Set(downloadsSnap.docs.map((d) => d.id));

  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];
  let importedLikes = 0;
  let importedPlaylists = 0;

  for (const like of payload.likes) {
    if (existingLikes.has(like.id)) continue;
    importedLikes += 1;
    const ref = doc(firestore, "users", uid, "likes", like.id);
    ops.push((b) =>
      b.set(ref, { ...trackFields(like), addedAt: Date.now() })
    );
  }

  for (const pl of payload.playlists) {
    const plId =
      pl.id && typeof pl.id === "string"
        ? pl.id
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    if (!existingPlaylists.has(plId)) {
      importedPlaylists += 1;
      const plRef = doc(firestore, "users", uid, "playlists", plId);
      ops.push((b) =>
        b.set(plRef, {
          name: pl.name.slice(0, 200),
          createdAt: pl.createdAt || Date.now(),
        })
      );
    }

    for (const t of pl.tracks) {
      const tRef = doc(firestore, "users", uid, "playlists", plId, "tracks", t.id);
      ops.push((b) =>
        b.set(tRef, { ...trackFields(t), addedAt: Date.now() }, { merge: true })
      );
    }
  }

  for (const dl of payload.downloadsManifest) {
    if (existingDownloads.has(dl.id)) continue;
    const dRef = doc(firestore, "users", uid, "downloads", dl.id);
    ops.push((b) =>
      b.set(dRef, { ...trackFields(dl), downloadedAt: Date.now() })
    );
  }

  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(firestore);
    for (const apply of ops.slice(i, i + 450)) {
      apply(batch);
    }
    await batch.commit();
  }

  return { importedLikes, importedPlaylists };
}

