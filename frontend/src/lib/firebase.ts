import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { generateJamRoomCode } from "./jam-room";
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  updatePassword,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  where,
  writeBatch,
  type Firestore,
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
import type {
  JamQueueItem,
  JamRoomState,
  LibraryPin,
  PlayHistoryEvent,
  PlaylistFolder,
  Track,
  TrackSource,
} from "./types";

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
    try {
      cachedFirestore = initializeFirestore(cachedApp, {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      cachedFirestore = getFirestore(cachedApp);
    }
  }
  return { app: cachedApp, auth: cachedAuth, firestore: cachedFirestore };
}

function formatFirebaseError(err: unknown): { code: string; message: string } {
  const codeRaw =
    typeof err === "object" && err !== null && "code" in err
      ? (err as { code?: unknown }).code
      : undefined;
  const code = typeof codeRaw === "string" && codeRaw ? codeRaw : "unknown";
  const message = err instanceof Error ? err.message : String(err);
  return { code, message };
}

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

let lastLoggedAuthUid: string | null = null;

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, (user) => {
    if (user?.uid && user.uid !== lastLoggedAuthUid) {
      lastLoggedAuthUid = user.uid;
      console.info(
        `[Pulse Firebase] Signed in uid=${user.uid}, projectId=${firebaseConfig.projectId || "unknown"}`
      );
    } else if (!user) {
      lastLoggedAuthUid = null;
    }
    cb(user);
  });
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
  return sendAccountPasswordReset(email);
}

export async function sendAccountPasswordReset(email: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.");
  }
  try {
    await sendPasswordResetEmail(fb.auth, trimmedEmail);
  } catch (err) {
    throw new Error(friendlyAuthError(err));
  }
}

export function extractPhoneFromSyntheticEmail(
  email: string | null | undefined
): string | null {
  if (!email) return null;
  const match = /^phone_(\d+)@phone\.pulse\.app$/i.exec(email.trim());
  return match ? match[1] : null;
}

export function formatUserIdentifier(
  user: Pick<User, "email" | "phoneNumber"> | null,
  profile?: { email?: string | null; phoneNumber?: string | null } | null
): string {
  if (!user) return "Pulse account";
  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  const realEmail = (syntheticPhone ? null : user.email) || profile?.email || null;
  const realPhone =
    user.phoneNumber || profile?.phoneNumber || syntheticPhone || null;
  return realEmail || realPhone || "Pulse account";
}

async function upsertUserProfile(
  uid: string,
  fields: {
    email?: string | null;
    linkedEmail?: string | null;
    phoneNumber?: string | null;
  }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const payload: Record<string, string | number> = {
    updatedAt: Date.now(),
  };
  if (fields.email) payload.email = fields.email;
  if (fields.linkedEmail) payload.linkedEmail = fields.linkedEmail;
  if (fields.phoneNumber) payload.phoneNumber = fields.phoneNumber;
  await setDoc(doc(fb.firestore, "users", uid), payload, { merge: true });
  const lookupEmail = (fields.linkedEmail || fields.email)?.trim().toLowerCase();
  const lookupPhone = fields.phoneNumber?.trim().replace(/\D/g, "");
  if (lookupEmail && lookupPhone) {
    await setDoc(
      doc(fb.firestore, "emailLookups", lookupEmail),
      {
        uid,
        phoneNumber: lookupPhone,
        updatedAt: Date.now(),
      },
      { merge: true }
    ).catch(() => {});
  }
}

export async function getUserProfile(
  uid: string
): Promise<{ email?: string | null; phoneNumber?: string | null } | null> {
  const fb = ensureFirebase();
  if (!fb) return null;
  try {
    const snap = await getDoc(doc(fb.firestore, "users", uid));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      email?: string | null;
      linkedEmail?: string | null;
      phoneNumber?: string | null;
    };
    return {
      email: data.linkedEmail ?? data.email ?? null,
      phoneNumber: data.phoneNumber ?? null,
    };
  } catch {
    return null;
  }
}

function toFirebaseAuthEmail(identifier: string): string {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    throw new Error("Please enter a valid email address or mobile number.");
  }
  return `phone_${digits}@phone.pulse.app`;
}

function toFirebaseAuthPassword(secret: string): string {
  const trimmed = secret.trim();
  return trimmed.length < 6 ? `pulse_${trimmed}` : trimmed;
}

export async function signInPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await signInWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(phoneNumber),
    toFirebaseAuthPassword(pin)
  );
  const digits = phoneNumber.trim().replace(/\D/g, "");
  if (digits) {
    void upsertUserProfile(cred.user.uid, { phoneNumber: digits }).catch(() => {});
  }
  return cred.user;
}

export async function signUpPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await createUserWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(phoneNumber),
    toFirebaseAuthPassword(pin)
  );
  const digits = phoneNumber.trim().replace(/\D/g, "");
  if (digits) {
    await upsertUserProfile(cred.user.uid, { phoneNumber: digits }).catch(() => {});
  }
  return cred.user;
}

export async function signUpPinAccount(params: {
  email?: string;
  phoneNumber?: string;
  pin?: string;
  password?: string;
}): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const trimmedEmail = params.email?.trim().toLowerCase() || "";
  const phoneDigits = params.phoneNumber?.trim().replace(/\D/g, "") || "";
  const primaryIdentifier = trimmedEmail || params.phoneNumber?.trim() || "";
  const rawSecret = params.pin?.trim() || params.password || "";
  const cred = await createUserWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(primaryIdentifier),
    toFirebaseAuthPassword(rawSecret)
  );
  await upsertUserProfile(cred.user.uid, {
    ...(trimmedEmail ? { email: trimmedEmail } : {}),
    ...(phoneDigits ? { phoneNumber: phoneDigits } : {}),
  }).catch(() => {});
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

  const rawSecret = params.password || params.pin || params.secret || "";
  const trimmedSecret = rawSecret.trim();
  const trimmedIdentifier = params.identifier.trim();
  const isEmailInput = trimmedIdentifier.includes("@");
  const email = toFirebaseAuthEmail(trimmedIdentifier);
  const password = toFirebaseAuthPassword(trimmedSecret);

  const trySignInWithSecretVariants = async (
    authEmail: string
  ): Promise<User> => {
    try {
      const cred = await signInWithEmailAndPassword(fb.auth, authEmail, password);
      return cred.user;
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: unknown }).code)
          : "";
      if (
        (code === "auth/invalid-credential" || code === "auth/wrong-password") &&
        /^\d{6}$/.test(trimmedSecret)
      ) {
        const legacyPadded = `pulse_${trimmedSecret}`;
        if (legacyPadded !== password) {
          const cred = await signInWithEmailAndPassword(
            fb.auth,
            authEmail,
            legacyPadded
          );
          return cred.user;
        }
      }
      throw err;
    }
  };

  const findPhoneForLinkedEmail = async (
    targetEmail: string
  ): Promise<string | null> => {
    try {
      const lookupSnap = await getDoc(
        doc(fb.firestore, "emailLookups", targetEmail)
      );
      if (lookupSnap.exists()) {
        const phone = (lookupSnap.data() as { phoneNumber?: unknown }).phoneNumber;
        if (typeof phone === "string" && phone.replace(/\D/g, "")) {
          return phone.replace(/\D/g, "");
        }
      }
    } catch {
      // Fall through to users query
    }

    try {
      const usersRef = collection(fb.firestore, "users");
      const linkedSnap = await getDocs(
        query(usersRef, where("linkedEmail", "==", targetEmail), limit(1))
      );
      if (!linkedSnap.empty) {
        const phone = (linkedSnap.docs[0].data() as { phoneNumber?: unknown })
          .phoneNumber;
        if (typeof phone === "string" && phone.replace(/\D/g, "")) {
          return phone.replace(/\D/g, "");
        }
      }

      const emailSnap = await getDocs(
        query(usersRef, where("email", "==", targetEmail), limit(1))
      );
      if (!emailSnap.empty) {
        const phone = (emailSnap.docs[0].data() as { phoneNumber?: unknown })
          .phoneNumber;
        if (typeof phone === "string" && phone.replace(/\D/g, "")) {
          return phone.replace(/\D/g, "");
        }
      }
    } catch {
      // Ignore query errors; original auth error will be surfaced
    }
    return null;
  };

  let user: User;
  try {
    user = await trySignInWithSecretVariants(email);
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";

    if (
      isEmailInput &&
      (code === "auth/invalid-credential" || code === "auth/user-not-found")
    ) {
      const linkedPhone = await findPhoneForLinkedEmail(
        trimmedIdentifier.toLowerCase()
      );
      if (linkedPhone) {
        user = await trySignInWithSecretVariants(toFirebaseAuthEmail(linkedPhone));
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  const phoneDigits = !isEmailInput
    ? trimmedIdentifier.replace(/\D/g, "")
    : syntheticPhone || "";
  if (phoneDigits) {
    void upsertUserProfile(user.uid, { phoneNumber: phoneDigits }).catch(() => {});
  } else if (user.email && !syntheticPhone) {
    void upsertUserProfile(user.uid, { email: user.email.toLowerCase() }).catch(
      () => {}
    );
  }
  return user;
}

export async function linkEmailToCurrentUser(
  email: string,
  password: string
): Promise<{ uid: string; email: string; phoneNumber: string | null }> {
  const fb = ensureFirebase();
  if (!fb || !fb.auth.currentUser) {
    throw new Error("Please sign in first.");
  }
  const user = fb.auth.currentUser;
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.");
  }
  const normalizedSecret = toFirebaseAuthPassword(password);
  const existingSyntheticPhone = extractPhoneFromSyntheticEmail(user.email);

  const getErrMeta = (e: unknown) => ({
    code:
      typeof e === "object" && e !== null && "code" in e
        ? String((e as { code: unknown }).code)
        : "",
    message: e instanceof Error ? e.message : String(e ?? ""),
    customData:
      typeof e === "object" && e !== null && "customData" in e
        ? (e as { customData: unknown }).customData
        : undefined,
  });

  try {
    await linkWithCredential(
      user,
      EmailAuthProvider.credential(trimmedEmail, normalizedSecret)
    );
  } catch (err) {
    const meta = getErrMeta(err);
    console.error("[Pulse Auth] linkWithCredential failed:", meta);

    if (meta.code === "auth/provider-already-linked") {
      try {
        await updateEmail(user, trimmedEmail);
        if (password.trim()) {
          await updatePassword(user, normalizedSecret);
        }
      } catch (updateErr) {
        const updateMeta = getErrMeta(updateErr);
        console.error("[Pulse Auth] updateEmail fallback failed:", updateMeta);
        if (updateMeta.code === "auth/operation-not-allowed") {
          await upsertUserProfile(user.uid, {
            email: trimmedEmail,
            linkedEmail: trimmedEmail,
            ...(existingSyntheticPhone
              ? { phoneNumber: existingSyntheticPhone }
              : {}),
          });
          return {
            uid: user.uid,
            email: trimmedEmail,
            phoneNumber: user.phoneNumber || existingSyntheticPhone,
          };
        }
        throw updateErr;
      }
    } else if (meta.code === "auth/operation-not-allowed") {
      await upsertUserProfile(user.uid, {
        email: trimmedEmail,
        linkedEmail: trimmedEmail,
        ...(existingSyntheticPhone
          ? { phoneNumber: existingSyntheticPhone }
          : {}),
      });
      return {
        uid: user.uid,
        email: trimmedEmail,
        phoneNumber: user.phoneNumber || existingSyntheticPhone,
      };
    } else {
      throw err;
    }
  }

  await upsertUserProfile(user.uid, {
    email: trimmedEmail,
    linkedEmail: trimmedEmail,
    ...(existingSyntheticPhone ? { phoneNumber: existingSyntheticPhone } : {}),
  });
  await user.reload();

  const reloadedSynthetic = extractPhoneFromSyntheticEmail(user.email);
  return {
    uid: user.uid,
    email: (!reloadedSynthetic && user.email) || trimmedEmail,
    phoneNumber: user.phoneNumber || existingSyntheticPhone,
  };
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
  const user = fb.auth.currentUser;
  const nextEmail = params.email?.trim().toLowerCase();
  const nextPhone = params.phoneNumber?.trim().replace(/\D/g, "");
  const nextSecret = params.pin?.trim() || params.password;

  if (nextEmail) {
    await updateEmail(user, nextEmail);
  }
  if (nextSecret) {
    await updatePassword(user, toFirebaseAuthPassword(nextSecret));
  }
  if (nextEmail || nextPhone) {
    await upsertUserProfile(user.uid, {
      ...(nextEmail ? { email: nextEmail } : {}),
      ...(nextPhone ? { phoneNumber: nextPhone } : {}),
    });
  }
  await user.reload();
  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  return {
    uid: user.uid,
    email: syntheticPhone ? null : user.email,
    phoneNumber: user.phoneNumber || nextPhone || syntheticPhone,
    hasPin: Boolean(params.pin),
    hasPassword: Boolean(params.password),
  };
}

export function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : String(err || "Unknown authentication error");

  switch (code) {
    case "auth/operation-not-allowed":
      if (!/link|verif|credential/i.test(message)) {
        return "Email/Password sign-in is disabled in Firebase Console.";
      }
      console.error("[Pulse Auth Error]", code, message);
      return `${code}: ${message}`;
    case "auth/credential-already-in-use":
    case "auth/email-already-in-use":
      return "This email is already linked to another account. Sign in with that email or use a different address.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Auth settings.";
    case "auth/weak-password":
      return "Password/PIN is too weak (use at least 6 characters).";
    case "auth/requires-recent-login":
      return "For security, please sign out and sign back in, then try linking your email again.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return `Incorrect email/mobile or PIN/password (${code}).`;
    case "auth/user-not-found":
      return `No account found with that email or mobile number (${code}).`;
    case "auth/invalid-email":
      return `Please enter a valid email address or mobile number (${code}).`;
    case "auth/too-many-requests":
      return `Too many attempts — please wait a moment and try again (${code}).`;
    case "auth/network-request-failed":
      return `Network error — check your internet connection (${code}).`;
    default:
      console.error("[Pulse Auth Error]", code || "NO_CODE", message);
      return code ? `${code}: ${message}` : message;
  }
}

export interface CloudLikedTrack extends Track {
  addedAt: number;
}

export interface CloudPlaylist {
  id: string;
  name: string;
  createdAt: number;
  folderId?: string;
  excludeFromTaste?: boolean;
}

export interface CloudLibraryMeta {
  pins: LibraryPin[];
  folders: PlaylistFolder[];
  updatedAt: number;
}

export interface CloudPlaylistTrack extends Track {
  playlistId: string;
  addedAt: number;
  order?: number;
}

export interface CloudPlaylistSnapshot extends CloudPlaylist {
  tracks: CloudPlaylistTrack[];
}

export interface CloudPlaylistTrackReplacement {
  playlistId: string;
  oldTrackId: string;
  track: Track & { addedAt?: number; order?: number };
}

export interface CloudDownloadManifest extends Track {
  downloadedAt: number;
}

function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}

function trackFields(track: Track) {
  return stripUndefinedFields({
    id: String(track.id).slice(0, 256),
    source: track.source as TrackSource,
    title: (track.title || "Untitled").slice(0, 500),
    artist: (track.artist || "Unknown Artist").slice(0, 500),
    album: (track.album || "").slice(0, 500),
    image: (track.image || "").slice(0, 2048),
    duration: Math.max(0, Number(track.duration) || 0),
  });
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

export function subscribeCloudLibraryMeta(
  uid: string,
  cb: (meta: CloudLibraryMeta) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const ref = doc(fb.firestore, "users", uid, "libraryMeta", "default");
  return onSnapshot(ref, (snap) => {
    if (!snap.exists()) {
      cb({ pins: [], folders: [], updatedAt: 0 });
      return;
    }
    const data = snap.data() as Partial<CloudLibraryMeta>;
    cb({
      pins: Array.isArray(data.pins) ? data.pins.slice(0, 6) : [],
      folders: Array.isArray(data.folders) ? data.folders.slice(0, 50) : [],
      updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : 0,
    });
  });
}

export async function upsertCloudLibraryMeta(
  uid: string,
  meta: { pins?: LibraryPin[]; folders?: PlaylistFolder[] }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const ref = doc(fb.firestore, "users", uid, "libraryMeta", "default");
  const snap = await getDoc(ref);
  const existing = snap.exists()
    ? (snap.data() as Partial<CloudLibraryMeta>)
    : {};
  const pins = (meta.pins ?? existing.pins ?? []).slice(0, 6);
  const folders = (meta.folders ?? existing.folders ?? []).slice(0, 50);
  await setDoc(ref, {
    pins,
    folders,
    updatedAt: Date.now(),
  });
}

export async function logCloudPlayHistoryEvent(
  uid: string,
  event: PlayHistoryEvent
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const eventId = `${event.playedAt}_${String(event.trackId).slice(0, 60)}`;
  await setDoc(
    doc(fb.firestore, "users", uid, "playHistory", eventId),
    stripUndefinedFields({
      trackId: String(event.trackId).slice(0, 256),
      source: event.source,
      title: (event.title || "Untitled").slice(0, 500),
      artist: (event.artist || "Unknown Artist").slice(0, 500),
      album: (event.album || "").slice(0, 500),
      image: (event.image || "").slice(0, 2048),
      duration: Math.max(0, Number(event.duration) || 0),
      playedAt: event.playedAt,
      monthKey: String(event.monthKey).slice(0, 20),
    })
  );
}

export async function getCloudPlayHistory(
  uid: string,
  maxEvents = 250
): Promise<PlayHistoryEvent[]> {
  const fb = ensureFirebase();
  if (!fb) return [];
  const q = query(
    collection(fb.firestore, "users", uid, "playHistory"),
    orderBy("playedAt", "desc"),
    limit(maxEvents)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as PlayHistoryEvent);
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

export async function createJamRoom(
  hostUid: string,
  hostName: string,
  roomName: string,
  initialTrack: Track | null
): Promise<string> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const roomCode = generateJamRoomCode(8);
  const now = Date.now();
  await setDoc(doc(fb.firestore, "jamRooms", roomCode), {
    roomCode,
    name: roomName.trim().slice(0, 120) || "Pulse Live Jam",
    hostUid,
    hostName: hostName.slice(0, 120),
    isPlaying: Boolean(initialTrack),
    positionSec: 0,
    currentTrack: initialTrack ? stripUndefinedFields(trackFields(initialTrack)) : null,
    createdAt: now,
    updatedAt: now,
  });
  return roomCode;
}

export function subscribeJamRoom(
  roomCode: string,
  cb: (room: JamRoomState | null) => void,
  onError?: (err: Error) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb || !roomCode) return () => {};
  return onSnapshot(
    doc(fb.firestore, "jamRooms", roomCode),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      const d = snap.data() as JamRoomState;
      cb({
        roomCode: d.roomCode || roomCode,
        name: d.name || "Pulse Live Jam",
        hostUid: d.hostUid || "",
        hostName: d.hostName || "Host",
        isPlaying: Boolean(d.isPlaying),
        positionSec: typeof d.positionSec === "number" ? d.positionSec : 0,
        currentTrack: d.currentTrack ?? null,
        createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
        updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : Date.now(),
      });
    },
    (err) => onError?.(err)
  );
}

export function subscribeJamQueue(
  roomCode: string,
  cb: (items: JamQueueItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb || !roomCode) return () => {};
  const q = query(
    collection(fb.firestore, "jamRooms", roomCode, "queue"),
    orderBy("order", "asc")
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: JamQueueItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data() as Omit<JamQueueItem, "itemId">;
        return {
          ...d,
          itemId: docSnap.id,
        };
      });
      cb(items);
    },
    (err) => onError?.(err)
  );
}

export async function addTrackToJamQueue(
  roomCode: string,
  track: Track,
  addedByUid: string,
  addedByName: string,
  order: number
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const itemId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(fb.firestore, "jamRooms", roomCode, "queue", itemId), {
    ...trackFields(track),
    addedByUid,
    addedByName: addedByName.slice(0, 120),
    addedAt: Date.now(),
    order,
  });
}

export async function removeTrackFromJamQueue(
  roomCode: string,
  itemId: string
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(doc(fb.firestore, "jamRooms", roomCode, "queue", itemId));
}

export async function updateJamPlaybackState(
  roomCode: string,
  patch: {
    currentTrack?: Track | null;
    isPlaying?: boolean;
    positionSec?: number;
  }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const payload: Record<string, unknown> = {
    updatedAt: Date.now(),
  };
  if (patch.currentTrack !== undefined) {
    payload.currentTrack = patch.currentTrack
      ? stripUndefinedFields(trackFields(patch.currentTrack))
      : null;
  }
  if (patch.isPlaying !== undefined) payload.isPlaying = patch.isPlaying;
  if (patch.positionSec !== undefined) payload.positionSec = Math.max(0, patch.positionSec);
  await updateDoc(doc(fb.firestore, "jamRooms", roomCode), payload);
}
