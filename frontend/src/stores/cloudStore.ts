"use client";

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { Track, CloudPlaylist, CloudPlaylistTrack, CloudDownloadManifest } from "@/lib/types";

interface CloudState {
  user: { uid: string; email?: string | null; phoneNumber?: string | null } | null;
  syncStatus: "idle" | "syncing" | "synced" | "failed";
  lastSync: number | null;
  playlists: CloudPlaylist[];
  playlistTracks: Map<string, CloudPlaylistTrack[]>;
  downloads: CloudDownloadManifest[];
  outboxCount: number;
}

interface CloudActions {
  setUser: (user: CloudState["user"]) => void;
  setSyncStatus: (status: CloudState["syncStatus"]) => void;
  setLastSync: (timestamp: number) => void;
  setPlaylists: (playlists: CloudPlaylist[]) => void;
  addPlaylist: (playlist: CloudPlaylist) => void;
  updatePlaylist: (id: string, updates: Partial<CloudPlaylist>) => void;
  removePlaylist: (id: string) => void;
  setPlaylistTracks: (playlistId: string, tracks: CloudPlaylistTrack[]) => void;
  setDownloads: (downloads: CloudDownloadManifest[]) => void;
  setOutboxCount: (count: number) => void;
}

const initialState: CloudState = {
  user: null,
  syncStatus: "idle",
  lastSync: null,
  playlists: [],
  playlistTracks: new Map(),
  downloads: [],
  outboxCount: 0,
};

export const useCloudStore = create<CloudState & CloudActions>()(
  subscribeWithSelector((set) => ({
    ...initialState,

    setUser: (user) => set({ user }),
    setSyncStatus: (syncStatus) => set({ syncStatus }),
    setLastSync: (lastSync) => set({ lastSync }),
    setPlaylists: (playlists) => set({ playlists }),
    addPlaylist: (playlist) =>
      set((state) => ({ playlists: [playlist, ...state.playlists] })),
    updatePlaylist: (id, updates) =>
      set((state) => ({
        playlists: state.playlists.map((p) => (p.id === id ? { ...p, ...updates } : p)),
      })),
    removePlaylist: (id) =>
      set((state) => ({
        playlists: state.playlists.filter((p) => p.id !== id),
        playlistTracks: new Map([...state.playlistTracks].filter(([k]) => k !== id)),
      })),
    setPlaylistTracks: (playlistId, tracks) =>
      set((state) => {
        const newMap = new Map(state.playlistTracks);
        newMap.set(playlistId, tracks);
        return { playlistTracks: newMap };
      }),
    setDownloads: (downloads) => set({ downloads }),
    setOutboxCount: (outboxCount) => set({ outboxCount }),
  }))
);

export const useCloudUser = () => useCloudStore((state) => state.user);
export const useSyncStatus = () => useCloudStore((state) => state.syncStatus);
export const useCloudPlaylists = () => useCloudStore((state) => state.playlists);
export const useCloudPlaylistTracks = (playlistId: string) =>
  useCloudStore((state) => state.playlistTracks.get(playlistId) || []);
export const useCloudDownloads = () => useCloudStore((state) => state.downloads);
export const useOutboxCount = () => useCloudStore((state) => state.outboxCount);
