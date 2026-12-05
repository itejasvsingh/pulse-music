import type { Track } from "./types.ts";

export interface BulkDownloadFailure {
  track: Track;
  error: string;
}

export interface BulkDownloadProgress {
  total: number;
  completed: number;
  failed: number;
  currentTrack: Track | null;
  failures: BulkDownloadFailure[];
  cancelled: boolean;
}

export interface RunBulkDownloadOptions {
  tracks: Track[];
  alreadyDownloadedIds: Set<string>;
  downloadOne: (track: Track, signal: AbortSignal) => Promise<void>;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (progress: BulkDownloadProgress) => void;
}

export async function runBulkDownload({
  tracks,
  alreadyDownloadedIds,
  downloadOne,
  concurrency = 2,
  signal,
  onProgress,
}: RunBulkDownloadOptions): Promise<BulkDownloadProgress> {
  const seen = new Set<string>();
  const pending: Track[] = [];
  for (const t of tracks) {
    if (!t?.id || seen.has(t.id) || alreadyDownloadedIds.has(t.id)) {
      continue;
    }
    seen.add(t.id);
    pending.push(t);
  }

  const state: BulkDownloadProgress = {
    total: pending.length,
    completed: 0,
    failed: 0,
    currentTrack: null,
    failures: [],
    cancelled: Boolean(signal?.aborted),
  };

  if (pending.length === 0 || signal?.aborted) {
    onProgress?.({ ...state, failures: [...state.failures] });
    return state;
  }

  const internalController = new AbortController();
  const onParentAbort = () => {
    state.cancelled = true;
    internalController.abort();
  };
  signal?.addEventListener("abort", onParentAbort, { once: true });

  const emit = () => {
    onProgress?.({
      ...state,
      failures: [...state.failures],
    });
  };

  const workerCount = Math.max(1, Math.min(3, concurrency, pending.length));
  let cursor = 0;

  const worker = async () => {
    while (!internalController.signal.aborted && cursor < pending.length) {
      const track = pending[cursor++];
      state.currentTrack = track;
      emit();

      try {
        await downloadOne(track, internalController.signal);
        if (!internalController.signal.aborted) {
          state.completed += 1;
        }
      } catch (err) {
        if (
          internalController.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          state.cancelled = true;
          break;
        }
        state.failed += 1;
        state.failures.push({
          track,
          error: err instanceof Error ? err.message : "Download failed",
        });
      }
      emit();
    }
  };

  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } finally {
    signal?.removeEventListener("abort", onParentAbort);
    state.currentTrack = null;
    emit();
  }

  return state;
}
