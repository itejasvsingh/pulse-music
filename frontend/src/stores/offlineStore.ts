"use client";

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { Track } from "@/lib/types";

export interface DownloadProgress {
  trackId: string;
  progress: number;
  status: "pending" | "downloading" | "completed" | "failed";
  error?: string;
}

export interface BulkDownloadProgress {
  total: number;
  completed: number;
  failed: number;
  currentTrack?: Track;
  trackProgress: Map<string, DownloadProgress>;
}

interface OfflineState {
  downloads: Map<string, DownloadProgress>;
  bulkProgress: BulkDownloadProgress | null;
  isDownloading: boolean;
  downloadQueue: string[];
  storageEstimate: { usage: number; quota: number } | null;
  persistentStorage: boolean;
}

interface OfflineActions {
  setDownloadProgress: (trackId: string, progress: Partial<DownloadProgress>) => void;
  removeDownload: (trackId: string) => void;
  clearDownloads: () => void;
  setBulkProgress: (progress: BulkDownloadProgress | null) => void;
  setIsDownloading: (downloading: boolean) => void;
  setDownloadQueue: (queue: string[]) => void;
  addToDownloadQueue: (trackId: string) => void;
  removeFromDownloadQueue: (trackId: string) => void;
  setStorageEstimate: (estimate: { usage: number; quota: number } | null) => void;
  setPersistentStorage: (persistent: boolean) => void;
}

const initialState: OfflineState = {
  downloads: new Map(),
  bulkProgress: null,
  isDownloading: false,
  downloadQueue: [],
  storageEstimate: null,
  persistentStorage: false,
};

export const useOfflineStore = create<OfflineState & OfflineActions>()(
  subscribeWithSelector((set) => ({
    ...initialState,

    setDownloadProgress: (trackId, progress) =>
      set((state) => {
        const existing = state.downloads.get(trackId) || {
          trackId,
          progress: 0,
          status: "pending" as const,
        };
        const newMap = new Map(state.downloads);
        newMap.set(trackId, { ...existing, ...progress });
        return { downloads: newMap };
      }),
    removeDownload: (trackId) =>
      set((state) => {
        const newMap = new Map(state.downloads);
        newMap.delete(trackId);
        return { downloads: newMap };
      }),
    clearDownloads: () => set({ downloads: new Map() }),
    setBulkProgress: (bulkProgress) => set({ bulkProgress }),
    setIsDownloading: (isDownloading) => set({ isDownloading }),
    setDownloadQueue: (downloadQueue) => set({ downloadQueue }),
    addToDownloadQueue: (trackId) =>
      set((state) => ({
        downloadQueue: state.downloadQueue.includes(trackId)
          ? state.downloadQueue
          : [...state.downloadQueue, trackId],
      })),
    removeFromDownloadQueue: (trackId) =>
      set((state) => ({
        downloadQueue: state.downloadQueue.filter((id) => id !== trackId),
      })),
    setStorageEstimate: (storageEstimate) => set({ storageEstimate }),
    setPersistentStorage: (persistentStorage) => set({ persistentStorage }),
  }))
);

export const useDownloadProgress = (trackId: string) =>
  useOfflineStore((state) => state.downloads.get(trackId));
export const useAllDownloads = () => useOfflineStore((state) => state.downloads);
export const useBulkProgress = () => useOfflineStore((state) => state.bulkProgress);
export const useIsDownloading = () => useOfflineStore((state) => state.isDownloading);
export const useDownloadQueue = () => useOfflineStore((state) => state.downloadQueue);
export const useStorageEstimate = () => useOfflineStore((state) => state.storageEstimate);
export const usePersistentStorage = () => useOfflineStore((state) => state.persistentStorage);