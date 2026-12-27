import type { OfflineMetaRecord } from "./db";

/** Between the 160 kbps downloads were once saved in and the 320 they are now, with room for the cover. */
const OLD_BELOW_KBPS = 240;
/** 320 kbps, for telling how much there is to load. */
const BYTES_PER_SECOND = 41_000;

type Saved = Pick<OfflineMetaRecord, "source" | "duration" | "sizeBytes" | "bestAudio">;

/** Saved before downloads were 320 kbps, and not yet known to have nothing better. */
export function isOldDownload(song: Saved): boolean {
  if (song.source !== "saavn" || song.bestAudio || !(song.duration > 0)) return false;
  return (song.sizeBytes * 8) / song.duration / 1000 < OLD_BELOW_KBPS;
}

export function upgradeSize(songs: Pick<Saved, "duration">[]): number {
  return songs.reduce((sum, song) => sum + song.duration * BYTES_PER_SECOND, 0);
}

export interface Connection {
  type?: string;
  saveData?: boolean;
}

/** Whether a lot can be loaded without using mobile data. "ask": this phone doesn't say. */
export function freeToLoad(connection: Connection | undefined, isPhone: boolean): "yes" | "no" | "ask" {
  if (connection?.saveData) return "no";
  if (connection?.type) return connection.type === "wifi" || connection.type === "ethernet" ? "yes" : "no";
  return isPhone ? "ask" : "yes";
}
