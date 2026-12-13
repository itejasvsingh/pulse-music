
"use client";

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { Track, TrackSource, PlaylistFolder, LibraryPin } from "@/lib/types";

export interface Playlist {
  id: string | number;
  name: string;
  createdAt: number;
  accountUid?: string;
  cloudPlaylistId?: string;
  folderId?: string;
  excludeFromTaste?: boolean;
  tracks: Track[];
}

interface LibraryState {
  likedTracks: Track[];
  likedTrackIds: Set<string>;
  playlists: Playlist[];
  playlistTracks: Map<string | number, Track[]>;
  folders: PlaylistFolder[];
  pins: LibraryPin[];
  offlineTracks: Track[];
  offlineTrackIds: Set<string>;
  offlineBytes: number;
}

interface LibraryActions {
  setLikedTracks: (tracks: Track[]) => void;
  addLikedTrack: (track: Track) => void;
  removeLikedTrack: (trackId: string) => void;
  toggleLikedTrack: (track: Track) => void;
  setPlaylists: (playlists: Playlist[]) => void;
  addPlaylist: (playlist: Playlist) => void;
  updatePlaylist: (id: string | number, updates: Partial<Playlist>) => void;
  removePlaylist: (id: string | number) => void;
  setPlaylistTracks: (playlistId: string | number, tracks: Track[]) => void;
  addTrackToPlaylist: (playlistId: string | number, track: Track) => void;
  removeTrackFromPlaylist: (playlistId: string | number, trackId: string) => void;
  reorderPlaylistTracks: (playlistId: string | number, trackIds: string[]) => void;
  setFolders: (folders: PlaylistFolder[]) => void;
  addFolder: (folder: PlaylistFolder) => void;
  updateFolder: (id: string, updates: Partial<PlaylistFolder>) => void;
  removeFolder: (id: string) => void;
  setPins: (pins: LibraryPin[]) => void;
  addPin: (pin: LibraryPin) => void;
  removePin: (trackId: string, source: TrackSource) => void;
  setOfflineTracks: (tracks: Track[]) => void;
  addOfflineTrack: (track: Track) => void;
  removeOfflineTrack: (trackId: string) => void;
  setOfflineBytes: (bytes: number) => void;
}

const initialState: LibraryState = {
  likedTracks: [],
  likedTrackIds: new Set(),
  playlists: [],
  playlistTracks: new Map(),
  folders: [],
  pins: [],
  offlineTracks: [],
  offlineTrackIds: new Set(),
  offlineBytes: 0,
};

export const useLibraryStore = create<LibraryState & LibraryActions>()(
  subscribeWithSelector((set, get) => ({
    ...initialState,
    setLikedTracks: (tracks) =>
      set({
        likedTracks: tracks,
        likedTrackIds: new Set(tracks.map((t) => t.id)),
      }),
    addLikedTrack: (track) =>
      set((state) => {
        if (state.likedTrackIds.has(track.id)) return state;
        return {
          likedTracks: [track, ...state.likedTracks],
          likedTrackIds: new Set([...state.likedTrackIds, track.id]),
        };
      }),
    removeLikedTrack: (trackId) =>
      set((state) => {
        const newIds = new Set(state.likedTrackIds);
        newIds.delete(trackId);
        return {
          likedTracks: state.likedTracks.filter((t) => t.id !== trackId),
          likedTrackIds: newIds,
        };
      }),
    toggleLikedTrack: (track) =>
      set((state) => {
        if (state.likedTrackIds.has(track.id)) {
          const newIds = new Set(state.likedTrackIds);
          newIds.delete(track.id);
          return {
            likedTracks: state.likedTracks.filter((t) => t.id !== track.id),
            likedTrackIds: newIds,
          };
        }
        return {
          likedTracks: [track, ...state.likedTracks],
          likedTrackIds: new Set([...state.likedTrackIds, track.id]),
        };
      }),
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
    addTrackToPlaylist: (playlistId, track) =>
      set((state) => {
        const newMap = new Map(state.playlistTracks);
        const existing = newMap.get(playlistId) || [];
        if (existing.some((t) => t.id === track.id)) return state;
        newMap.set(playlistId, [track, ...existing]);
        return { playlistTracks: newMap };
      }),
    removeTrackFromPlaylist: (playlistId, trackId) =>
      set((state) => {
        const newMap = new Map(state.playlistTracks);
        const existing = newMap.get(playlistId) || [];
        newMap.set(playlistId, existing.filter((t) => t.id !== trackId));
        return { playlistTracks: newMap };
      }),
    reorderPlaylistTracks: (playlistId, trackIds) =>
      set((state) => {
        const newMap = new Map(state.playlistTracks);
        const existing = newMap.get(playlistId) || [];
        const byId = new Map(existing.map((t) => [t.id, t]));
        const reordered = trackIds.map((id) => byId.get(id)).filter(Boolean) as Track[];
        newMap.set(playlistId, reordered);
        return { playlistTracks: newMap };
      }),
    setFolders: (folders) => set({ folders }),
    addFolder: (folder) => set((state) => ({ folders: [...state.folders, folder] })),
    updateFolder: (id, updates) =>
      set((state) => ({
        folders: state.folders.map((f) => (f.id === id ? { ...f, ...updates } : f)),
      })),
    removeFolder: (id) =>
      set((state) => ({
        folders: state.folders.filter((f) => f.id !== id),
      })),
    setPins: (pins) => set({ pins }),
    addPin: (pin) => set((state) => ({ pins: [...state.pins, pin] })),
    removePin: (trackId, source) =>
      set((state) => ({
        pins: state.pins.filter((p) => !(p.id === trackId && p.source === source)),
      })),
    setOfflineTracks: (tracks) =>
      set({
        offlineTracks: tracks,
        offlineTrackIds: new Set(tracks.map((t) => t.id)),
      }),
    addOfflineTrack: (track) =>
      set((state) => {
        if (state.offlineTrackIds.has(track.id)) return state;
        return {
          offlineTracks: [track, ...state.offlineTracks],
          offlineTrackIds: new Set([...state.offlineTrackIds, track.id]),
        };
      }),
    removeOfflineTrack: (trackId) =>
      set((state) => {
        const newIds = new Set(state.offlineTrackIds);
        newIds.delete(trackId);
        return {
          offlineTracks: state.offlineTracks.filter((t) => t.id !== trackId),
          offlineTrackIds: newIds,
        };
      }),
    setOfflineBytes: (offlineBytes) => set({ offlineBytes }),
  }))
);

export const useLikedTracks = () => useLibraryStore((state) => state.likedTracks);
export const useLikedTrackIds = () => useLibraryStore((state) => state.likedTrackIds);
export const usePlaylists = () => useLibraryStore((state) => state.playlists);
export const usePlaylistTracks = (playlistId: string | number) =>
  useLibraryStore((state) => state.playlistTracks.get(playlistId) || []);
export const useFolders = () => useLibraryStore((state) => state.folders);
export const usePins = () => useLibraryStore((state) => state.pins);
export const useOfflineTracks = () => useLibraryStore((state) => state.offlineTracks);
export const useOfflineTrackIds = () => useLibraryStore((state) => state.offlineTrackIds);
export const useOfflineBytes = () => useLibraryStore((state) => state.offlineBytes);
