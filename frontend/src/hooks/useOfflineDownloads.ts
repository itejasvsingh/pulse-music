"use client";

import type { User } from "firebase/auth";
import { useCallback, useEffect, useRef, useState } from "react";
import { runBulkDownload, type BulkDownloadProgress } from "@/lib/bulkDownload";
import { db, dexieOutboxStore } from "@/lib/db";
import {
  deleteCloudDownloadManifest,
  upsertCloudDownloadManifest,
} from "@/lib/firebase";
import {
  downloadTrackForOffline,
  isQuotaExceededError,
  revokeOfflineArtworkUrl,
  STORAGE_FULL_MESSAGE,
} from "@/lib/offline";
import { enqueueOutboxOperation } from "@/lib/offline-outbox";
import { formatBytes } from "@/lib/format";
import type { SaavnQuality, Track } from "@/lib/types";

interface UseOfflineDownloadsOptions {
  user: User | null;
  saavnQuality: SaavnQuality;
  offlineIdSet: Set<string>;
  offlineIdSetRef: React.MutableRefObject<Set<string>>;
  missingManifestTracks: Track[];
  showToast: (msg: string) => void;
}

export function useOfflineDownloads({
  user,
  saavnQuality,
  offlineIdSet,
  offlineIdSetRef,
  missingManifestTracks,
  showToast,
}: UseOfflineDownloadsOptions) {
  const [restoringDownloads, setRestoringDownloads] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<
    Record<string, number>
  >({});
  const [downloadStatus, setDownloadStatus] = useState<Record<string, string>>(
    {}
  );
  const [downloadErrors, setDownloadErrors] = useState<Record<string, boolean>>(
    {}
  );
  const [bulkProgress, setBulkProgress] = useState<BulkDownloadProgress | null>(
    null
  );

  const bulkControllerRef = useRef<AbortController | null>(null);
  const downloadQueueRef = useRef<Track[]>([]);
  const activeDownloadsRef = useRef<number>(0);
  const downloadControllersRef = useRef<Map<string, AbortController>>(
    new Map()
  );
  const pumpDownloadQueueRef = useRef<() => void>(() => {});

  const pumpDownloadQueue = useCallback(() => {
    while (
      activeDownloadsRef.current < 2 &&
      downloadQueueRef.current.length > 0
    ) {
      const next = downloadQueueRef.current.shift();
      if (!next) break;
      activeDownloadsRef.current += 1;
      const controller = new AbortController();
      downloadControllersRef.current.set(next.id, controller);

      downloadTrackForOffline(
        next,
        (pct) => {
          setDownloadProgress((prev) => ({ ...prev, [next.id]: pct }));
        },
        controller.signal,
        saavnQuality,
        (status) => {
          setDownloadStatus((prev) => {
            if (!status) {
              const copy = { ...prev };
              delete copy[next.id];
              return copy;
            }
            return { ...prev, [next.id]: status };
          });
        }
      )
        .then(async () => {
          if (user) {
            await upsertCloudDownloadManifest(user.uid, next).catch(() => {});
          }
          setDownloadErrors((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          showToast(`Downloaded "${next.title}"`);
        })
        .catch((err) => {
          setDownloadProgress((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          setDownloadErrors((prev) => ({ ...prev, [next.id]: true }));
          showToast(
            isQuotaExceededError(err)
              ? STORAGE_FULL_MESSAGE
              : err instanceof Error
              ? err.message
              : "Offline download failed"
          );
        })
        .finally(() => {
          setDownloadStatus((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          downloadControllersRef.current.delete(next.id);
          activeDownloadsRef.current -= 1;
          pumpDownloadQueueRef.current();
        });
    }
  }, [saavnQuality, showToast, user]);

  useEffect(() => {
    pumpDownloadQueueRef.current = pumpDownloadQueue;
  }, [pumpDownloadQueue]);

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      if (offlineIdSet.has(track.id)) return;
      if (
        downloadControllersRef.current.has(track.id) ||
        downloadQueueRef.current.some((t) => t.id === track.id)
      ) {
        return;
      }
      setDownloadErrors((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      setDownloadProgress((prev) => ({ ...prev, [track.id]: 1 }));
      downloadQueueRef.current.push(track);
      pumpDownloadQueue();
    },
    [offlineIdSet, pumpDownloadQueue]
  );

  const handleCancelBulkDownload = useCallback(() => {
    bulkControllerRef.current?.abort();
  }, []);

  const handleDownloadBatch = useCallback(
    async (tracks: Track[]) => {
      if (bulkControllerRef.current) {
        showToast("A bulk download is already running");
        return;
      }
      const controller = new AbortController();
      bulkControllerRef.current = controller;

      try {
        const result = await runBulkDownload({
          tracks,
          alreadyDownloadedIds: offlineIdSetRef.current,
          concurrency: 2,
          signal: controller.signal,
          onProgress: (p) => setBulkProgress(p),
          downloadOne: async (t, sig) => {
            await downloadTrackForOffline(
              t,
              (pct) => {
                setDownloadProgress((prev) => ({ ...prev, [t.id]: pct }));
              },
              sig,
              saavnQuality
            );
            if (user) {
              await upsertCloudDownloadManifest(user.uid, t).catch(() => {});
            }
            setDownloadErrors((prev) => {
              const copy = { ...prev };
              delete copy[t.id];
              return copy;
            });
          },
        });

        if (result.total === 0) {
          showToast("All tracks are already downloaded");
        } else if (result.cancelled) {
          showToast(
            `Download cancelled (${result.completed}/${result.total} saved)`
          );
        } else if (result.failed > 0) {
          const hitQuota = result.failures.some(
            (f) => f.error === STORAGE_FULL_MESSAGE || f.error.toLowerCase().includes("storage is full")
          );
          showToast(
            hitQuota
              ? STORAGE_FULL_MESSAGE
              : `Downloaded ${result.completed}/${result.total} (${result.failed} failed)`
          );
        } else {
          showToast(`Downloaded ${result.completed} tracks`);
        }
      } finally {
        bulkControllerRef.current = null;
        setBulkProgress(null);
      }
    },
    [offlineIdSetRef, saavnQuality, showToast, user]
  );

  const handleCancelDownload = useCallback(
    (track: Track) => {
      downloadQueueRef.current = downloadQueueRef.current.filter(
        (t) => t.id !== track.id
      );
      const ctrl = downloadControllersRef.current.get(track.id);
      if (ctrl) ctrl.abort();
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      showToast(`Cancelled "${track.title}"`);
    },
    [showToast]
  );

  const handleClearAllDownloads = useCallback(async () => {
    const existing = await db.offlineMeta.toArray();
    for (const r of existing) {
      revokeOfflineArtworkUrl(r.id);
    }
    await db.transaction(
      "rw",
      db.offlineDownloads,
      db.offlineMeta,
      db.streamCache,
      async () => {
        await db.offlineDownloads.clear();
        await db.offlineMeta.clear();
        await db.streamCache.clear();
      }
    );
    if (user) {
      await Promise.all(
        existing.map((r) =>
          deleteCloudDownloadManifest(user.uid, r.id).catch(() => {})
        )
      );
    }
    setDownloadProgress({});
    setDownloadErrors({});
    showToast("Cleared all offline downloads");
  }, [showToast, user]);

  const handleRestoreDownloads = useCallback(async () => {
    if (restoringDownloads || missingManifestTracks.length === 0) return;
    setRestoringDownloads(true);
    const queueList = [...missingManifestTracks];
    const worker = async () => {
      while (queueList.length > 0) {
        const next = queueList.shift();
        if (!next) break;
        const already = await db.offlineMeta.get(next.id);
        if (already) continue;
        try {
          setDownloadProgress((prev) => ({ ...prev, [next.id]: 1 }));
          await downloadTrackForOffline(next, (pct) => {
            setDownloadProgress((prev) => ({ ...prev, [next.id]: pct }));
          });
        } catch {
          setDownloadProgress((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    setRestoringDownloads(false);
    showToast("Downloads restore finished");
  }, [missingManifestTracks, restoringDownloads, showToast]);

  const handleDeleteOffline = useCallback(
    async (track: Track) => {
      revokeOfflineArtworkUrl(track.id);
      await db.transaction(
        "rw",
        db.offlineDownloads,
        db.offlineMeta,
        db.streamCache,
        async () => {
          await db.offlineDownloads.delete(track.id);
          await db.offlineMeta.delete(track.id);
          await db.streamCache.delete(track.id);
        }
      );
      if (user) {
        const isOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        if (isOffline) {
          await enqueueOutboxOperation(
            dexieOutboxStore,
            user.uid,
            "delete_download_manifest",
            { trackId: track.id }
          ).catch(() => {});
        } else {
          await deleteCloudDownloadManifest(user.uid, track.id).catch(
            async () => {
              await enqueueOutboxOperation(
                dexieOutboxStore,
                user.uid,
                "delete_download_manifest",
                { trackId: track.id }
              ).catch(() => {});
            }
          );
        }
      }
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      showToast("Removed offline download");
    },
    [showToast, user]
  );

  const handleCleanupOrphanedDownloads = useCallback(
    async (extraProtectedIds?: Iterable<string>) => {
      const [likedRows, playlistRows, offlineRows] = await Promise.all([
        db.likedTracks.toArray(),
        db.playlistTracks.toArray(),
        db.offlineDownloads.toArray(),
      ]);
      const keepIds = new Set<string>();
      for (const r of likedRows) keepIds.add(r.id);
      for (const r of playlistRows) keepIds.add(r.id);
      if (extraProtectedIds) {
        for (const id of extraProtectedIds) keepIds.add(id);
      }

      const orphaned = offlineRows.filter((r) => !keepIds.has(r.id));
      if (orphaned.length === 0) {
        showToast("No unused offline tracks to clean up");
        return;
      }

      let freedBytes = 0;
      for (const r of orphaned) {
        freedBytes += r.sizeBytes || 0;
        revokeOfflineArtworkUrl(r.id);
      }

      const orphanIds = orphaned.map((r) => r.id);
      await db.transaction(
        "rw",
        db.offlineDownloads,
        db.offlineMeta,
        db.streamCache,
        async () => {
          await db.offlineDownloads.bulkDelete(orphanIds);
          await db.offlineMeta.bulkDelete(orphanIds);
          await db.streamCache.bulkDelete(orphanIds);
        }
      );

      if (user) {
        await Promise.all(
          orphanIds.map((id) =>
            deleteCloudDownloadManifest(user.uid, id).catch(() => {})
          )
        );
      }

      showToast(
        `Cleaned up ${orphaned.length} unused ${orphaned.length === 1 ? "track" : "tracks"} (${formatBytes(freedBytes)} freed)`
      );
    },
    [showToast, user]
  );

  const handleDeleteOfflineIds = useCallback(
    async (trackIds: string[], label?: string) => {
      if (trackIds.length === 0) return;
      const existing = await db.offlineMeta.bulkGet(trackIds);
      let freedBytes = 0;
      for (const rec of existing) {
        if (rec) {
          freedBytes += rec.sizeBytes || 0;
          revokeOfflineArtworkUrl(rec.id);
        }
      }
      await db.transaction(
        "rw",
        db.offlineDownloads,
        db.offlineMeta,
        db.streamCache,
        async () => {
          await db.offlineDownloads.bulkDelete(trackIds);
          await db.offlineMeta.bulkDelete(trackIds);
          await db.streamCache.bulkDelete(trackIds);
        }
      );
      if (user) {
        await Promise.all(
          trackIds.map((id) => deleteCloudDownloadManifest(user.uid, id).catch(() => {}))
        );
      }
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        for (const id of trackIds) delete copy[id];
        return copy;
      });
      showToast(
        label
          ? `Removed ${label} offline cache (${formatBytes(freedBytes)} freed)`
          : `Removed ${trackIds.length} offline tracks (${formatBytes(freedBytes)} freed)`
      );
    },
    [showToast, user]
  );

  return {
    restoringDownloads,
    downloadProgress,
    downloadStatus,
    downloadErrors,
    bulkProgress,
    handleDownloadTrack,
    handleCancelBulkDownload,
    handleDownloadBatch,
    handleCancelDownload,
    handleClearAllDownloads,
    handleRestoreDownloads,
    handleDeleteOffline,
    handleCleanupOrphanedDownloads,
    handleDeleteOfflineIds,
  };
}
