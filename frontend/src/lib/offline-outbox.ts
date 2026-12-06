export type OutboxOperationType =
  | "toggle_like"
  | "create_playlist"
  | "rename_playlist"
  | "delete_playlist"
  | "add_playlist_track"
  | "remove_playlist_track"
  | "reorder_playlist_tracks"
  | "update_playlist_meta"
  | "upsert_library_meta"
  | "upsert_download_manifest"
  | "delete_download_manifest"
  | "log_play_event";

export interface SyncOutboxRecord {
  id?: number;
  uid: string;
  op: OutboxOperationType;
  payload: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

export interface OutboxStore {
  add(record: Omit<SyncOutboxRecord, "id">): Promise<number>;
  listByUid(uid: string): Promise<SyncOutboxRecord[]>;
  remove(id: number): Promise<void>;
  updateAttempt(id: number, attempts: number, lastError: string): Promise<void>;
}

export interface ReplayOutboxResult {
  processed: number;
  succeeded: number;
  failed: number;
}

export async function enqueueOutboxOperation(
  store: OutboxStore,
  uid: string,
  op: OutboxOperationType,
  payload: Record<string, unknown>
): Promise<number> {
  return store.add({
    uid,
    op,
    payload,
    createdAt: Date.now(),
    attempts: 0,
  });
}

export async function replayOutboxOperations(
  store: OutboxStore,
  uid: string,
  execute: (entry: SyncOutboxRecord) => Promise<void>
): Promise<ReplayOutboxResult> {
  const entries = (await store.listByUid(uid)).sort(
    (a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0)
  );
  let succeeded = 0;
  let failed = 0;

  for (const entry of entries) {
    if (entry.id === undefined) continue;
    try {
      await execute(entry);
      await store.remove(entry.id);
      succeeded += 1;
    } catch (error) {
      failed += 1;
      const msg = error instanceof Error ? error.message : String(error);
      await store.updateAttempt(entry.id, entry.attempts + 1, msg);
    }
  }

  return {
    processed: entries.length,
    succeeded,
    failed,
  };
}
