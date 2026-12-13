"use client";

import { useEffect } from "react";
import { useCloudStore } from "@/stores";
import { replayOutboxOperations } from "@/lib/offline-outbox";
import { dexieOutboxStore } from "@/lib/db";

let isRegistered = false;
let periodicSyncRegistered = false;

/**
 * Registers the service worker message handlers for background sync.
 * Call once at app startup (e.g., in a useEffect in layout.tsx or page.tsx).
 */
export function registerBackgroundSyncHandlers() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (isRegistered) return;
  isRegistered = true;

  navigator.serviceWorker.addEventListener("message", async (event) => {
    const { type } = event.data || {};
    switch (type) {
      case "SYNC_LIBRARY_NOW":
        await syncNow();
        break;
      case "SYNC_LIBRARY_PERIODIC":
        await periodicSync();
        break;
      case "FLUSH_FIRESTORE_QUEUE":
        await flushOutbox();
        break;
    }
  });

  // Also listen for online event to trigger immediate sync
  window.addEventListener("online", async () => {
    await syncNow();
    await flushOutbox();
  });
}

/**
 * Registers periodic background sync (requires user permission).
 * Call after user grants permission or on first load if already granted.
 */
export async function registerPeriodicSync() {
  if (periodicSyncRegistered) return;
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    // Check if periodicSync is supported
    if (!("periodicSync" in registration)) return;
    
    // Note: periodic-background-sync permission is not standard yet
    // This will work in browsers that support it (Chrome 80+)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (registration as any).periodicSync.register("library-sync", {
      minInterval: 12 * 60 * 60 * 1000, // 12 hours
    });
    periodicSyncRegistered = true;
  } catch (e) {
    console.warn("Periodic sync registration failed:", e);
  }
}

/**
 * Triggers an immediate library sync with the cloud.
 */
export async function syncNow() {
  const { setSyncStatus, user } = useCloudStore.getState();
  if (!user?.uid) return;

  setSyncStatus("syncing");
  try {
    window.dispatchEvent(new CustomEvent("pulse:sync-now", { detail: { userId: user.uid } }));
    setSyncStatus("synced");
  } catch (e) {
    console.error("Sync failed:", e);
    setSyncStatus("failed");
  }
}

/**
 * Periodic sync - lighter weight, just checks for changes.
 */
export async function periodicSync() {
  const { setSyncStatus, user } = useCloudStore.getState();
  if (!user?.uid) return;

  setSyncStatus("syncing");
  try {
    window.dispatchEvent(new CustomEvent("pulse:sync-periodic", { detail: { userId: user.uid } }));
    setSyncStatus("synced");
  } catch (e) {
    console.error("Periodic sync failed:", e);
    setSyncStatus("failed");
  }
}

/**
 * Flushes the Firestore outbox queue.
 */
export async function flushOutbox() {
  const { user } = useCloudStore.getState();
  if (!user?.uid) return;

  try {
    await replayOutboxOperations(dexieOutboxStore, user.uid, async (entry) => {
      window.dispatchEvent(new CustomEvent("pulse:flush-outbox", { detail: { entry } }));
    });
    // Note: We can't easily get the remaining count without the store
    // The component will update it
  } catch (e) {
    console.error("Outbox flush failed:", e);
  }
}

/**
 * Hook to set up background sync in a component.
 */
export function useBackgroundSync() {
  const { user } = useCloudStore();

  useEffect(() => {
    registerBackgroundSyncHandlers();
    if (user?.uid) {
      registerPeriodicSync();
    }
  }, [user?.uid]);
}

export function requestPeriodicSyncPermission(): Promise<PermissionStatus> {
  if (typeof navigator === "undefined" || !("permissions" in navigator)) {
    return Promise.resolve({ state: "unsupported", name: "periodic-background-sync", onchange: null } as unknown as PermissionStatus);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return navigator.permissions.query({ name: "periodic-background-sync" as any });
}