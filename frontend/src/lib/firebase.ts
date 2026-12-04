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
  getDoc,
  getDocs,
  initializeFirestore,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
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
 * On first sign-in, merge local Dexie likes, playlists, and downloads manifest
 * into Firestore without overwriting existing cloud documents.
 */
export async function mergeLocalLibraryToFirestore(uid: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const { firestore } = fb;

  const [localLikes, localPlaylists, localPlaylistTracks, localDownloads] =
    await Promise.all([
      db.likedTracks.toArray(),
      db.playlists.toArray(),
      db.playlistTracks.toArray(),
      db.offlineDownloads.toArray(),
    ]);

  // 1. Merge Likes (by track id, never overwrite)
  for (const like of localLikes) {
    const ref = doc(firestore, "users", uid, "likes", like.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...trackFields(like),
        addedAt: like.addedAt || Date.now(),
      });
    }
  }

  // 2. Merge Playlists & their tracks
  for (const pl of localPlaylists) {
    if (pl.id == null) continue;
    const cloudPlId = `local-${pl.id}`;
    const plRef = doc(firestore, "users", uid, "playlists", cloudPlId);
    const plSnap = await getDoc(plRef);
    if (!plSnap.exists()) {
      await setDoc(plRef, {
        name: pl.name,
        createdAt: pl.createdAt || Date.now(),
      });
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
      const tSnap = await getDoc(tRef);
      if (!tSnap.exists()) {
        await setDoc(tRef, {
          ...trackFields(t),
          addedAt: t.addedAt || Date.now(),
        });
      }
    }
  }

  // 3. Merge Downloads manifest (metadata only, no audio)
  for (const dl of localDownloads) {
    const dRef = doc(firestore, "users", uid, "downloads", dl.id);
    const dSnap = await getDoc(dRef);
    if (!dSnap.exists()) {
      await setDoc(dRef, {
        ...trackFields(dl),
        downloadedAt: dl.downloadedAt || Date.now(),
      });
    }
  }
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
  await Promise.all(tracksSnap.docs.map((d) => deleteDoc(d.ref)));
  await deleteDoc(doc(fb.firestore, "users", uid, "playlists", playlistId));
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
  const existing = await getDoc(ref);
  if (existing.exists()) return false;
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
