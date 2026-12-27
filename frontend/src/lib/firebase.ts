/**
 * Accounts and sync. Firebase is most of the code Pulse would otherwise load before showing
 * anything, so it is loaded when first used.
 */
import type * as Cloud from "./firebase-cloud";

export type {
  CloudDownloadManifest,
  CloudLikedTrack,
  CloudPlaylist,
  CloudPlaylistTrack,
} from "./firebase-core";
export {
  extractPhoneFromSyntheticEmail,
  formatUserIdentifier,
  friendlyAuthError,
  isFirebaseConfigured,
} from "./firebase-shared";

let loading: Promise<typeof Cloud> | undefined;

export function loadFirebase(): Promise<typeof Cloud> {
  loading ??= import("./firebase-cloud").catch((error: unknown) => {
    loading = undefined; // So the next use tries again
    throw error;
  });
  return loading;
}

type Later<F> = F extends (...args: infer A) => Promise<infer R> ? (...args: A) => Promise<R> : never;

function later<K extends keyof typeof Cloud>(name: K): Later<(typeof Cloud)[K]> {
  return (async (...args: unknown[]) => {
    const run = (await loadFirebase())[name] as (...args: unknown[]) => unknown;
    return run(...args);
  }) as Later<(typeof Cloud)[K]>;
}

type Subscribe<F> = F extends (...args: infer A) => () => void ? (...args: A) => () => void : never;

function laterSubscription<K extends keyof typeof Cloud>(name: K): Subscribe<(typeof Cloud)[K]> {
  return ((...args: unknown[]) => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    const start = () => {
      loadFirebase().then(
        (cloud) => {
          if (!cancelled) stop = (cloud[name] as (...args: unknown[]) => () => void)(...args);
        },
        (error: unknown) => {
          console.warn("Loading accounts failed", error);
          if (!cancelled) window.addEventListener("online", start, { once: true });
        }
      );
    };
    start();
    return () => {
      cancelled = true;
      window.removeEventListener("online", start);
      stop?.();
    };
  }) as Subscribe<(typeof Cloud)[K]>;
}

export const subscribeAuth = laterSubscription("subscribeAuth");
export const subscribeCloudDownloadsManifest = laterSubscription("subscribeCloudDownloadsManifest");
export const subscribeCloudLibraryMeta = laterSubscription("subscribeCloudLibraryMeta");
export const subscribeCloudLikes = laterSubscription("subscribeCloudLikes");
export const subscribeCloudPlaylistTracks = laterSubscription("subscribeCloudPlaylistTracks");
export const subscribeCloudPlaylists = laterSubscription("subscribeCloudPlaylists");
export const addCloudPlaylistTrack = later("addCloudPlaylistTrack");
export const cleanupProbePlaylist = later("cleanupProbePlaylist");
export const createCloudPlaylist = later("createCloudPlaylist");
export const deduplicateSeededCloudPlaylists = later("deduplicateSeededCloudPlaylists");
export const deleteCloudDownloadManifest = later("deleteCloudDownloadManifest");
export const deleteCloudPlaylist = later("deleteCloudPlaylist");
export const getCloudLibrarySnapshot = later("getCloudLibrarySnapshot");
export const getCloudPlayHistory = later("getCloudPlayHistory");
export const getCloudPlaylistSnapshot = later("getCloudPlaylistSnapshot");
export const getUserProfile = later("getUserProfile");
export const importCloudLibrary = later("importCloudLibrary");
export const linkAccountCredentials = later("linkAccountCredentials");
export const linkEmailToCurrentUser = later("linkEmailToCurrentUser");
export const logCloudPlayHistoryEvent = later("logCloudPlayHistoryEvent");
export const mergeLocalLibraryToFirestore = later("mergeLocalLibraryToFirestore");
export const removeCloudPlaylistTrack = later("removeCloudPlaylistTrack");
export const renameCloudPlaylist = later("renameCloudPlaylist");
export const reorderCloudPlaylistTracks = later("reorderCloudPlaylistTracks");
export const replaceCloudPlaylistContents = later("replaceCloudPlaylistContents");
export const sendAccountPasswordReset = later("sendAccountPasswordReset");
export const signInPinAccount = later("signInPinAccount");
export const signOutUser = later("signOutUser");
export const signUpPinAccount = later("signUpPinAccount");
export const toggleCloudLike = later("toggleCloudLike");
export const updateCloudPlaylistMeta = later("updateCloudPlaylistMeta");
export const upsertCloudDownloadManifest = later("upsertCloudDownloadManifest");
export const upsertCloudLibraryMeta = later("upsertCloudLibraryMeta");
export const upsertSeededCloudPlaylist = later("upsertSeededCloudPlaylist");
