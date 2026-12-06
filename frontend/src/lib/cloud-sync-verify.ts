export const SERVER_SYNC_TIMEOUT_MS = 15_000;
export const COMMIT_TIMEOUT_MS = 20_000;
export const BATCH_OPS_LIMIT = 100;

export async function commitBatchWithTimeout(options: {
  playlistName: string;
  batchIndex: number;
  totalBatches: number;
  opCount: number;
  commit: () => Promise<void>;
  timeoutMs?: number;
  log?: (message: string) => void;
}): Promise<void> {
  const {
    playlistName,
    batchIndex,
    totalBatches,
    opCount,
    commit,
    timeoutMs = COMMIT_TIMEOUT_MS,
    log = console.info,
  } = options;

  const startedAt = Date.now();
  log(
    `[Pulse Firebase] ${playlistName}: committing batch ${batchIndex}/${totalBatches} (${opCount} ops)...`
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      commit(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `[Pulse Firebase] ${playlistName}: batch ${batchIndex}/${totalBatches} commit timed out after ${timeoutMs}ms`
              )
            ),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  const elapsedMs = Date.now() - startedAt;
  log(
    `[Pulse Firebase] ${playlistName}: committed batch ${batchIndex}/${totalBatches} in ${elapsedMs} ms`
  );
}

export async function verifyServerPlaylistSync(options: {
  playlistName: string;
  expectedCount: number;
  waitForPendingWrites: () => Promise<void>;
  getServerTrackCount: () => Promise<number>;
  timeoutMs?: number;
  log?: (message: string) => void;
}): Promise<number> {
  const {
    playlistName,
    expectedCount,
    waitForPendingWrites,
    getServerTrackCount,
    timeoutMs = SERVER_SYNC_TIMEOUT_MS,
    log = console.info,
  } = options;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      waitForPendingWrites(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `[Pulse Firebase] ${playlistName}: timed out waiting for server writes after ${timeoutMs}ms`
              )
            ),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  const serverCount = await getServerTrackCount();
  log(
    `[Pulse Firebase] ${playlistName}: wrote ${expectedCount}, server has ${serverCount}`
  );

  if (serverCount < expectedCount) {
    throw new Error(
      `[Pulse Firebase] ${playlistName}: server has ${serverCount} tracks, expected at least ${expectedCount}`
    );
  }

  return serverCount;
}
