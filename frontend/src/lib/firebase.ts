import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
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
  updateDoc,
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

export async function resetPasswordEmail(email: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  await sendPasswordResetEmail(fb.auth, email);
}

async function callPhonePinEndpoint(
  endpoint: string,
  phoneNumber: string,
  pin: string
): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phoneNumber, pin }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    code?: string;
    detail?: string;
  };
  if (!res.ok || !data.token) {
    const err = new Error(data.detail || "Phone authentication failed.") as Error & {
      code?: string;
    };
    err.code = data.code || "PHONE_AUTH_ERROR";
    throw err;
  }
  const cred = await signInWithCustomToken(fb.auth, data.token);
  return cred.user;
}

export async function signInPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  return callPhonePinEndpoint("/api/auth/phone/login", phoneNumber, pin);
}

export async function signUpPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  return callPhonePinEndpoint("/api/auth/phone/signup", phoneNumber, pin);
}

function toFirebaseAuthEmail(identifier: string): string {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, "");
  return `phone_${digits}@phone.pulse.app`;
}

function toFirebaseAuthPassword(secret: string): string {
  const trimmed = secret.trim();
  if (/^\d{4,6}$/.test(trimmed)) {
    return `pulse_${trimmed}`;
  }
  return secret;
}

export async function signUpPinAccount(params: {
  email?: string;
  phoneNumber?: string;
  pin?: string;
  password?: string;
}): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const res = await fetch("/api/auth/pin/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    code?: string;
    detail?: string;
  };
  if (
    !res.ok &&
    (res.status === 501 ||
      res.status === 503 ||
      data.code === "PHONE_AUTH_UNCONFIGURED")
  ) {
    const primaryIdentifier = params.email?.trim() || params.phoneNumber?.trim() || "";
    const rawSecret = params.pin?.trim() || params.password || "";
    const cred = await createUserWithEmailAndPassword(
      fb.auth,
      toFirebaseAuthEmail(primaryIdentifier),
      toFirebaseAuthPassword(rawSecret)
    );
    return cred.user;
  }
  if (!res.ok || !data.token) {
    const err = new Error(data.detail || "Account creation failed.") as Error & {
      code?: string;
    };
    err.code = data.code || "PIN_AUTH_ERROR";
    throw err;
  }
  const cred = await signInWithCustomToken(fb.auth, data.token);
  return cred.user;
}

export async function signInPinAccount(params: {
  identifier: string;
  pin?: string;
  password?: string;
  secret?: string;
}): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const res = await fetch("/api/auth/pin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    code?: string;
    detail?: string;
  };
  const fallbackSecret = params.password || params.pin || params.secret || "";
  if (
    !res.ok &&
    (res.status === 501 ||
      res.status === 503 ||
      data.code === "PHONE_AUTH_UNCONFIGURED") &&
    fallbackSecret
  ) {
    const cred = await signInWithEmailAndPassword(
      fb.auth,
      toFirebaseAuthEmail(params.identifier),
      toFirebaseAuthPassword(fallbackSecret)
    );
    return cred.user;
  }
  if (
    !res.ok &&
    data.code === "UNKNOWN_ACCOUNT" &&
    fallbackSecret &&
    params.identifier.includes("@")
  ) {
    // Fallback for legacy Firebase Email+Password accounts
    return signInEmail(params.identifier.trim(), fallbackSecret);
  }
  if (!res.ok || !data.token) {
    const err = new Error(data.detail || "Sign in failed.") as Error & {
      code?: string;
    };
    err.code = data.code || "PIN_AUTH_ERROR";
    throw err;
  }
  const cred = await signInWithCustomToken(fb.auth, data.token);
  return cred.user;
}

export async function linkAccountCredentials(params: {
  email?: string;
  phoneNumber?: string;
  pin?: string;
  password?: string;
}): Promise<{
  uid: string;
  email?: string | null;
  phoneNumber?: string | null;
  hasPin?: boolean;
  hasPassword?: boolean;
}> {
  const fb = ensureFirebase();
  if (!fb || !fb.auth.currentUser) {
    throw new Error("Please sign in first.");
  }
  const idToken = await fb.auth.currentUser.getIdToken();
  const res = await fetch("/api/auth/pin/link", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    uid?: string;
    email?: string | null;
    phoneNumber?: string | null;
    hasPin?: boolean;
    hasPassword?: boolean;
    code?: string;
    detail?: string;
  };
  if (!res.ok) {
    const err = new Error(data.detail || "Failed to update account.") as Error & {
      code?: string;
    };
    err.code = data.code || "LINK_ERROR";
    throw err;
  }
  await fb.auth.currentUser.reload();
  return {
    uid: data.uid || fb.auth.currentUser.uid,
    email: data.email ?? fb.auth.currentUser.email,
    phoneNumber: data.phoneNumber ?? fb.auth.currentUser.phoneNumber,
    hasPin: data.hasPin,
    hasPassword: data.hasPassword,
  };
}

export function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  switch (code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Incorrect email or password.";
    case "auth/user-not-found":
      return "No account found with that email.";
    case "auth/weak-password":
      return "Password is too weak (use at least 6 characters).";
    case "auth/email-already-in-use":
      return "An account with this email already exists.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many attempts — please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error — check your internet connection.";
    case "WRONG_PIN":
    case "WRONG_PASSWORD":
    case "NO_PIN_SET":
    case "NO_PASSWORD_SET":
    case "UNKNOWN_PHONE":
    case "UNKNOWN_ACCOUNT":
    case "LOCKED_OUT":
    case "WEAK_PIN":
    case "PHONE_EXISTS":
    case "EMAIL_EXISTS":
    case "INVALID_PHONE":
    case "INVALID_EMAIL":
    case "INVALID_PIN":
    case "INVALID_PASSWORD":
    case "PIN_REQUIRED":
    case "MISSING_IDENTIFIER":
    case "MISSING_CREDENTIAL":
    case "INVALID_TOKEN":
    case "PHONE_AUTH_UNCONFIGURED":
      return err instanceof Error ? err.message : "Authentication failed.";
    default:
      return err instanceof Error ? err.message : "Authentication failed.";
  }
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
  order?: number;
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
      db.offlineMeta.toArray(),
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

export async function deleteCloudDownloadManifest(
  uid: string,
  trackId: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(doc(fb.firestore, "users", uid, "downloads", trackId));
}
