import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import {
  ensureFirebase,
  stripUndefinedFields,
  trackFields,
  type CloudDownloadManifest,
  type CloudLibraryMeta,
} from "./firebase-core";
import type { LibraryPin, PlayHistoryEvent, PlaylistFolder, Track } from "./types";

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
