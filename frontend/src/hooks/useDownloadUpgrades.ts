"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from "react";
import { db, type OfflineMetaRecord } from "@/lib/db";
import { getDownloadQuality, subscribeToDownloadQuality } from "@/lib/download-quality";
import { freeToLoad, isOldDownload, upgradeSize, type Connection } from "@/lib/download-upgrade";
import { isQuotaExceededError, upgradeDownload } from "@/lib/offline";
import { isAppleMobile } from "@/lib/platform";
import type { Track } from "@/lib/types";

const ASK_KEY = "pulse_upgrade_ask_after";
const ASK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;
/** Leaves opening the app and starting a song alone. */
const START_AFTER_MS = 12_000;
const MAX_FAILURES_IN_A_ROW = 3;

type NetworkInformation = Connection & EventTarget;
const connection = () => (navigator as { connection?: NetworkInformation }).connection;
const network = () =>
  freeToLoad(connection(), isAppleMobile() || /Android/.test(navigator.userAgent));

export interface UpgradeProgress {
  song: OfflineMetaRecord;
  percent: number;
  done: number;
  total: number;
}

interface UseDownloadUpgradesOptions {
  downloads: OfflineMetaRecord[];
  currentTrackRef: MutableRefObject<Track | null>;
  showToast: (message: string) => void;
}

/**
 * Replaces Saavn songs downloaded in 160 kbps by 320 ones, one at a time and only on Wi-Fi.
 * iPhones don't tell web apps what they are connected to, so there the user is asked first.
 */
export function useDownloadUpgrades({ downloads, currentTrackRef, showToast }: UseDownloadUpgradesOptions) {
  const quality = useSyncExternalStore(subscribeToDownloadQuality, getDownloadQuality, () => "high" as const);
  // Someone who chose smaller downloads wants to keep them
  const waiting = quality === "high" ? downloads.filter(isOldDownload) : [];
  const [question, setQuestion] = useState<{ count: number; bytes: number } | null>(null);
  const [progress, setProgress] = useState<UpgradeProgress | null>(null);
  const allowed = useRef(false);
  const running = useRef<AbortController | null>(null);

  const run = useCallback(async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    let done = 0;
    let finished = 0;
    let failures = 0;
    const tried = new Set<string>();
    try {
      while (!controller.signal.aborted && failures < MAX_FAILURES_IN_A_ROW) {
        const songs = await db.offlineMeta.toArray();
        // The song that is playing reads from the copy that would be replaced
        const next = songs.find(
          (song) => isOldDownload(song) && !tried.has(song.id) && song.id !== currentTrackRef.current?.id
        );
        if (!next) break;
        tried.add(next.id);
        try {
          // Songs that failed are not tried again now, so they no longer count
          const left = songs.filter((song) => isOldDownload(song) && !tried.has(song.id) && song.id !== currentTrackRef.current?.id);
          const total = finished + 1 + left.length;
          const show = (percent: number) => setProgress({ song: next, percent, done: finished, total });
          show(0);
          if (await upgradeDownload(next, controller.signal, show)) done += 1;
          failures = 0;
        } catch (error) {
          if (controller.signal.aborted) break;
          console.warn(`Upgrading "${next.title}" failed`, error);
          // The old copy is still there; a full phone won't have room for the next one either
          if (isQuotaExceededError(error)) break;
          failures += 1;
        }
        finished += 1;
      }
    } finally {
      running.current = null;
      setProgress(null);
      if (done > 0) showToast(`${done} ${done === 1 ? "download is" : "downloads are"} now in 320 kbps`);
    }
  }, [currentTrackRef, showToast]);

  const hasWork = waiting.length > 0;
  const latestWaiting = useRef(waiting);
  useEffect(() => {
    latestWaiting.current = waiting;
  });

  useEffect(() => {
    if (quality === "saver") running.current?.abort();
  }, [quality]);

  useEffect(() => {
    if (!hasWork) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const free = navigator.onLine ? network() : "no";
      if (free === "no" || (free === "ask" && !allowed.current)) running.current?.abort();
      if (free === "no" || document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        if (free === "yes" || allowed.current) {
          void run().catch((error: unknown) => console.warn("Upgrading downloads stopped", error));
          return;
        }
        if (Date.now() < Number(localStorage.getItem(ASK_KEY) ?? 0)) return;
        const songs = latestWaiting.current.filter((song) => song.id !== currentTrackRef.current?.id);
        if (songs.length > 0) setQuestion({ count: songs.length, bytes: upgradeSize(songs) });
      }, START_AFTER_MS);
    };
    check();
    const link = connection();
    link?.addEventListener?.("change", check);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      link?.removeEventListener?.("change", check);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [hasWork, run, currentTrackRef]);

  return {
    progress,
    stop: () => running.current?.abort(),
    question: quality === "high" ? question : null,
    accept: () => {
      allowed.current = true;
      localStorage.removeItem(ASK_KEY);
      setQuestion(null);
      void run().catch((error: unknown) => console.warn("Upgrading downloads stopped", error));
    },
    close: () => {
      if (!allowed.current) localStorage.setItem(ASK_KEY, String(Date.now() + ASK_AGAIN_MS));
      setQuestion(null);
    },
  };
}
