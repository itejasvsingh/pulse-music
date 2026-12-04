import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  initializeFirestore,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { db } from "./db";
import type { Track, TrackSource } from "./types";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedFirestore: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; firestore: Firestore } | null {
  if (typeof window === "undefined" || !isFirebaseConfigured) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  if (!cachedFirestore) {
    cachedFirestore = initializeFirestore(cachedApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  }
  return { app: cachedApp, auth: cachedAuth, firestore: cachedFirestore };
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, cb);
}

export async function signInEmail(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await signInWithEmailAndPassword(fb.auth, email, password);
  return cred.user;
}

export async function signUpEmail(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await createUserWithEmailAndPassword(fb.auth, email, password);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export interface CloudLikedTrack extends Track {
  addedAt: number;
}

export interface CloudPlaylist {
  id: string;
  name: string;
  createdAt: number;
}

export interface CloudPlaylistTrack extends Track {
  playlistId: string;
  addedAt: number;
}

export interface CloudDownloadManifest extends Track {
  downloadedAt: number;
}

function trackFields(track: Track) {
  return {
    id: track.id,
    source: track.source as TrackSource,
    title: track.title,
    artist: track.artist,
    album: track.album || "",
    image: track.image || "",
    duration: Number(track.duration) || 0,
  };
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

  const [localLikes, localPlaylists, localPlaylistTracks, localDownloads] =
    await Promise.all([
      db.likedTracks.toArray(),
      db.playlists.toArray(),
      db.playlistTracks.toArray(),
      db.offlineDownloads.toArray(),
    ]);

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
    const cloudPlId = `local-${pl.id}`;
    if (!existingPlaylistIds.has(cloudPlId)) {
      const plRef = doc(firestore, "users", uid, "playlists", cloudPlId);
      ops.push((b) =>
        b.set(plRef, {
          name: pl.name,
          createdAt: pl.createdAt || Date.now(),
        })
      );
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
      await db.playlists.clear();
      await db.playlistTracks.clear();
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
      const data = d.data() as { name: string; createdAt: number };
      return {
        id: d.id,
        name: data.name,
        createdAt: data.createdAt,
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
    const list: CloudPlaylistTrack[] = snap.docs.map((d) => {
      const data = d.data() as CloudLikedTrack;
      return { ...data, id: d.id, playlistId };
    });
    cb(list);
  });
}

export function subscribeCloudDownloadsManifest(
  uid: string,
  cb: (items: CloudDownloadManifest[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const q = query(
    collection(fb.firestore, "users", uid, "downloads"),
    orderBy("downloadedAt", "desc")
  );
  return onSnapshot(q, (snap) => {
    const list: CloudDownloadManifest[] = snap.docs.map((d) => {
      const data = d.data() as CloudDownloadManifest;
      return { ...data, id: d.id };
    });
    cb(list);
  });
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
  await setDoc(doc(fb.firestore, "users", uid, "playlists", id), {
    name: name.trim(),
    createdAt: Date.now(),
  });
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

export async function addCloudPlaylistTrack(
  uid: string,
  playlistId: string,
  track: Track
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
  await setDoc(ref, { ...trackFields(track), addedAt: Date.now() });
  return true;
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

export async function upsertCloudDownloadManifest(
  uid: string,
  track: Track
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await setDoc(doc(fb.firestore, "users", uid, "downloads", track.id), {
    ...trackFields(track),
    downloadedAt: Date.now(),
  });
}

export async function deleteCloudDownloadManifest(
  uid: string,
  trackId: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(doc(fb.firestore, "users", uid, "downloads", trackId));
}
