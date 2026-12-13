"use client";

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { Track, RepeatMode, EqPresetId, SleepTimerState } from "@/lib/types";

interface PlayerState {
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  isOfflinePlayback: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  saavnQuality: "160kbps" | "320kbps";
  playbackRate: number;
  sleepTimer: SleepTimerState;
  autoPlayRadio: boolean;
  eqPreset: EqPresetId;
  audioRef: HTMLAudioElement | null;
  audioARef: HTMLAudioElement | null;
  audioBRef: HTMLAudioElement | null;
  localEqAudioRef: HTMLAudioElement | null;
}

interface PlayerActions {
  setQueue: (queue: Track[], index?: number) => void;
  addToQueue: (tracks: Track[], index?: number) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (nextQueue: Track[]) => void;
  clearQueue: () => void;
  setQueueIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsLoadingTrack: (loading: boolean) => void;
  setIsOfflinePlayback: (offline: boolean) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimer: (timer: SleepTimerState) => void;
  setAutoPlayRadio: (enabled: boolean) => void;
  setShuffle: (shuffle: boolean) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setSaavnQuality: (quality: "160kbps" | "320kbps") => void;
  setEqPreset: (preset: EqPresetId) => void;
  setAudioRef: (ref: HTMLAudioElement | null) => void;
  setAudioARef: (ref: HTMLAudioElement | null) => void;
  setAudioBRef: (ref: HTMLAudioElement | null) => void;
  setLocalEqAudioRef: (ref: HTMLAudioElement | null) => void;
  playNext: () => void;
  playPrev: () => void;
  seekTo: (time: number) => void;
}

const initialState: PlayerState = {
  queue: [],
  queueIndex: -1,
  isPlaying: false,
  isLoadingTrack: false,
  isOfflinePlayback: false,
  currentTime: 0,
  duration: 0,
  shuffle: false,
  repeatMode: "off",
  saavnQuality: "160kbps",
  playbackRate: 1,
  sleepTimer: null,
  autoPlayRadio: true,
  eqPreset: "flat",
  audioRef: null,
  audioARef: null,
  audioBRef: null,
  localEqAudioRef: null,
};

export const usePlayerStore = create<PlayerState & PlayerActions>()(
  subscribeWithSelector((set, get) => ({
    ...initialState,
    setQueue: (queue, index = 0) => set({ queue, queueIndex: index }),
    addToQueue: (tracks, index) =>
      set((state) => {
        const newQueue = [...state.queue];
        if (index !== undefined && index >= 0 && index <= newQueue.length) {
          newQueue.splice(index, 0, ...tracks);
        } else {
          newQueue.push(...tracks);
        }
        return { queue: newQueue };
      }),
    removeFromQueue: (index) =>
      set((state) => {
        const newQueue = state.queue.filter((_, i) => i !== index);
        let newIndex = state.queueIndex;
        if (index < state.queueIndex) newIndex -= 1;
        else if (index === state.queueIndex && newIndex >= newQueue.length) newIndex = newQueue.length - 1;
        return { queue: newQueue, queueIndex: newIndex };
      }),
    reorderQueue: (nextQueue) => set({ queue: nextQueue }),
    clearQueue: () => set({ queue: [], queueIndex: -1 }),
    setQueueIndex: (index) => set({ queueIndex: index }),
    setIsPlaying: (isPlaying) => set({ isPlaying }),
    setIsLoadingTrack: (isLoadingTrack) => set({ isLoadingTrack }),
    setIsOfflinePlayback: (isOfflinePlayback) => set({ isOfflinePlayback }),
    setCurrentTime: (currentTime) => set({ currentTime }),
    setDuration: (duration) => set({ duration }),
    setPlaybackRate: (playbackRate) => set({ playbackRate }),
    setSleepTimer: (sleepTimer) => set({ sleepTimer }),
    setAutoPlayRadio: (autoPlayRadio) => set({ autoPlayRadio }),
    setShuffle: (shuffle) => set({ shuffle }),
    setRepeatMode: (repeatMode) => set({ repeatMode }),
    setSaavnQuality: (saavnQuality) => set({ saavnQuality }),
    setEqPreset: (eqPreset) => set({ eqPreset }),
    setAudioRef: (audioRef) => set({ audioRef }),
    setAudioARef: (audioARef) => set({ audioARef }),
    setAudioBRef: (audioBRef) => set({ audioBRef }),
    setLocalEqAudioRef: (localEqAudioRef) => set({ localEqAudioRef }),
    playNext: () => {
      const { queue, queueIndex, repeatMode } = get();
      if (queue.length === 0) return;
      let nextIndex = queueIndex + 1;
      if (nextIndex >= queue.length) {
        if (repeatMode === "all") nextIndex = 0;
        else return;
      }
      set({ queueIndex: nextIndex });
    },
    playPrev: () => {
      const { queue, queueIndex, repeatMode } = get();
      if (queue.length === 0) return;
      let prevIndex = queueIndex - 1;
      if (prevIndex < 0) {
        if (repeatMode === "all") prevIndex = queue.length - 1;
        else return;
      }
      set({ queueIndex: prevIndex });
    },
    seekTo: (time: number) => set({ currentTime: time }),
  }))
);

export const useCurrentTrack = () =>
  usePlayerStore((state) =>
    state.queueIndex >= 0 && state.queueIndex < state.queue.length
      ? state.queue[state.queueIndex]
      : null
  );
export const useQueue = () => usePlayerStore((state) => state.queue);
export const useQueueIndex = () => usePlayerStore((state) => state.queueIndex);
export const useIsPlaying = () => usePlayerStore((state) => state.isPlaying);
export const usePlaybackState = () =>
  usePlayerStore((state) => ({
    isPlaying: state.isPlaying,
    currentTime: state.currentTime,
    duration: state.duration,
    shuffle: state.shuffle,
    repeatMode: state.repeatMode,
    playbackRate: state.playbackRate,
  }));