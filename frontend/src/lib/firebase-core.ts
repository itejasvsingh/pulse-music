import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-shared";
import type {
  LibraryPin,
  PlaylistFolder,
  Track,
  TrackSource,
} from "./types";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedFirestore: Firestore | null = null;

export function ensureFirebase(): { app: FirebaseApp; auth: Auth; firestore: Firestore } | null {
  if (typeof window === "undefined" || !isFirebaseConfigured) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    try {
      // What getAuth does, without the pop-up sign-in it prepares by loading a script from Google
      cachedAuth = initializeAuth(cachedApp, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      });
    } catch {
      cachedAuth = getAuth(cachedApp);
    }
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

export function formatFirebaseError(err: unknown): { code: string; message: string } {
  const codeRaw =
    typeof err === "object" && err !== null && "code" in err
      ? (err as { code?: unknown }).code
      : undefined;
  const code = typeof codeRaw === "string" && codeRaw ? codeRaw : "unknown";
  const message = err instanceof Error ? err.message : String(err);
  return { code, message };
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

export function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}

export function trackFields(track: Track) {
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
