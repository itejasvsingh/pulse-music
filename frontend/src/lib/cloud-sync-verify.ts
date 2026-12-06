export const SERVER_SYNC_TIMEOUT_MS = 15_000;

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
