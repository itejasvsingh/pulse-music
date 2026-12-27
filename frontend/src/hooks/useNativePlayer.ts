"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { db } from "@/lib/db";
import { getNativePlayer, type NativeOptions, type NativeSleepTimer, type NativeState } from "@/lib/native-player";
import { recordRecentlyPlayed } from "@/lib/db";
import type { RepeatMode, Track } from "@/lib/types";

interface UseNativePlayerOptions {
  queue: Track[];
  queueIndex: number;
  options: NativeOptions;
  downloadedIds: Set<string>;
  currentTrackRef: MutableRefObject<Track | null>;
  setQueue: (queue: Track[]) => void;
  setQueueIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsLoadingTrack: (loading: boolean) => void;
  setIsOfflinePlayback: (offline: boolean) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setShuffle: (shuffle: boolean) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimer: (timer: NativeSleepTimer) => void;
  emitPlaybackTime: (time: number) => void;
  showToast: (message: string) => void;
}

/**
 * Keeps this page and the Android app's player in step. Does nothing in a normal browser.
 * The app decides what plays; the page sends queue edits and options, and shows what the app reports.
 */
export function useNativePlayer(props: UseNativePlayerOptions) {
  const { queue, queueIndex, downloadedIds } = props;
  const { repeat, shuffle, rate, radio, quality, sleep } = props.options;
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  // Options are sent only after taking over what the app is already doing
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const native = getNativePlayer();
    if (!native) return;
    let songKey = "";
    let lastError: string | null = null;
    let knownQueue: Track[] = [];
    let sleeping = false;

    const show = (state: NativeState) => {
      const p = latest.current;
      if (state.queue) {
        knownQueue = state.queue;
        if (state.queue.length > 0) p.setQueue(state.queue);
      }
      if (state.index < 0) return;
      p.setQueueIndex(state.index);
      p.setIsPlaying(state.playing);
      p.setIsLoadingTrack(state.loading);
      if (state.duration > 0) p.setDuration(state.duration);

      const track = knownQueue[state.index] ?? p.queue[state.index];
      const key = `${state.revision}:${state.index}:${track?.id}`;
      if (track && key !== songKey && state.playing) {
        songKey = key;
        p.setCurrentTime(state.position);
        p.setIsOfflinePlayback(p.downloadedIds.has(track.id));
        void recordRecentlyPlayed(track).catch(() => {});
      }
      if (p.currentTrackRef.current?.id === track?.id) p.emitPlaybackTime(state.position);

      // The timer ended in the app, which has paused the music
      if (sleeping && !state.sleep) p.setSleepTimer(null);
      sleeping = Boolean(state.sleep);

      if (state.error && state.error !== lastError) p.showToast(state.error);
      lastError = state.error;
    };

    const unsubscribe = native.subscribe(show);
    let cancelled = false;
    void native.hello().then((state) => {
      if (cancelled) return;
      if (state.index >= 0) {
        const p = latest.current;
        p.setShuffle(state.shuffle);
        p.setRepeatMode(state.repeat);
        p.setPlaybackRate(state.rate);
        p.setSleepTimer(state.sleep);
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    getNativePlayer()?.syncQueue(queue, queueIndex);
  }, [queue, queueIndex]);

  useEffect(() => {
    if (!ready) return;
    getNativePlayer()?.setOptions({ repeat, shuffle, rate, radio, quality, sleep });
  }, [ready, repeat, shuffle, rate, radio, quality, sleep]);

  // One copy at a time: a change during a copy is picked up by the next run
  const copying = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const native = getNativePlayer();
    if (!native || !ready) return;
    copying.current = copying.current
      .then(async () => {
        // Read from storage: downloadedIds is empty at first, which would delete the app's copies
        const ids = await db.offlineDownloads.toCollection().primaryKeys();
        await native.syncDownloads(
          new Set(ids),
          async (id) => (await db.offlineDownloads.get(id))?.audioBlob
        );
      })
      .catch((error: unknown) => console.warn("Copying downloads to the app failed", error));
  }, [ready, downloadedIds]);
}
