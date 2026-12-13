"use client";

import { useState } from "react";
import { Trash2, RefreshCw, AlertCircle, CheckCircle2, Download } from "lucide-react";
import { formatBytes } from "@/lib/format";
import { useStorageEstimate, usePersistentStorage, useOfflineStore } from "@/stores";

interface StorageManagerProps {
  onDeleteTrack?: (trackId: string) => Promise<void>;
  onClearAll?: () => Promise<void>;
}

export function StorageManager({ onDeleteTrack, onClearAll }: StorageManagerProps) {
  const estimate = useStorageEstimate();
  const persistent = usePersistentStorage();
  const { downloads, clearDownloads, setStorageEstimate, removeDownload } = useOfflineStore();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const usagePct = estimate && estimate.quota > 0
    ? (estimate.usage / estimate.quota * 100)
    : 0;

  const handleClearAll = async () => {
    if (!confirm("Delete all offline tracks? This cannot be undone.")) return;
    if (onClearAll) {
      await onClearAll();
    } else {
      await clearDownloads();
    }
    await refreshEstimate();
  };

  const handleDeleteTrack = async (trackId: string) => {
    setDeleting(trackId);
    try {
      if (onDeleteTrack) {
        await onDeleteTrack(trackId);
      } else {
        removeDownload(trackId);
      }
    } finally {
      setDeleting(null);
    }
  };

  const refreshEstimate = async () => {
    setRefreshing(true);
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est) setStorageEstimate({ usage: est.usage!, quota: est.quota! });
      }
    } finally {
      setRefreshing(false);
    }
  };

  const getUsageColor = (pct: number) => {
    if (pct > 90) return "bg-rose-500";
    if (pct > 70) return "bg-amber-500";
    return "bg-cyan-500";
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Storage Quota
          </span>
          <div className="flex items-center gap-1.5">
            {persistent && (
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Persistent
              </span>
            )}
            {estimate && estimate.quota > 0 && usagePct > 85 && (
              <span className="text-[10px] text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />
                Near limit
              </span>
            )}
          </div>
        </div>
        <div className="h-2 bg-zinc-200 dark:bg-zinc-700 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${getUsageColor(usagePct)}`}
            style={{ width: `${Math.min(usagePct, 100)}%` }}
          />
        </div>
        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 text-right">
          {estimate
            ? `${formatBytes(estimate.usage)} / ${formatBytes(estimate.quota)} (${usagePct.toFixed(1)}%)`
            : "Unknown"}
        </p>
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        <button
          onClick={handleClearAll}
          disabled={deleting !== null}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear All Offline
        </button>
        <button
          onClick={refreshEstimate}
          disabled={refreshing}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh Quota
        </button>
      </div>

      {/* Per-track breakdown */}
      {downloads.size > 0 && (
        <details className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3">
          <summary className="flex items-center justify-between cursor-pointer text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <span>{downloads.size} offline tracks</span>
            <Download className="h-4 w-4 text-zinc-400" />
          </summary>
          <div className="mt-2 space-y-1 max-h-48 overflow-y-auto pr-1">
            {Array.from(downloads.entries())
              .sort((a, b) => (b[1].progress || 0) - (a[1].progress || 0))
              .map(([id, d]) => (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 text-[11px] p-1.5 rounded-lg bg-white/50 dark:bg-zinc-900/50"
                >
                  <span className="truncate max-w-[180px] text-zinc-700 dark:text-zinc-300">{id}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-zinc-500 tabular-nums w-10 text-right">
                      {d.progress !== undefined ? `${d.progress}%` : d.status}
                    </span>
                    <button
                      onClick={() => handleDeleteTrack(id)}
                      disabled={deleting === id}
                      className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-30"
                      aria-label="Delete offline track"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </details>
      )}
    </div>
  );
}