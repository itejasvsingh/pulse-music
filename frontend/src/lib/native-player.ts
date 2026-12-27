import type { RepeatMode, Track } from "./types";

/**
 * Talks to the Android app, which plays the music itself so it keeps going while the phone is
 * locked. The app adds `window.PulseNative`; in a normal browser there is none and nothing here
 * runs. The native side lives in android/app/src/main/java/app/pulse/music.
 */
export interface NativeBridge {
  postMessage(message: string): void;
  onmessage: ((event: { data: string }) => void) | null;
}

export type NativeSleepTimer =
  | { mode: "minutes"; endsAt: number }
  | { mode: "end_of_track" }
  | null;

export interface NativeState {
  /** The last play or edit command the app had handled when it sent this. */
  revision: number;
  index: number;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  repeat: RepeatMode;
  shuffle: boolean;
  rate: number;
  sleep: NativeSleepTimer;
  error: string | null;
  /** The Android app's version. Missing before 1.3. */
  appVersion?: string;
  /** Only sent when the queue may have changed. */
  queue?: Track[];
}

export interface NativeOptions {
  repeat: RepeatMode;
  shuffle: boolean;
  rate: number;
  radio: boolean;
  sleep: NativeSleepTimer;
}

type Reply = { ok?: boolean; ids?: string[] } & Partial<NativeState>;

const CHUNK_BYTES = 384 * 1024; // a multiple of 3, so the base64 pieces have no padding inside

export class NativePlayer {
  private readonly bridge: NativeBridge;
  private revision = 0;
  private nextRequest = 1;
  private readonly requests = new Map<number, (reply: Reply) => void>();
  private readonly listeners = new Set<(state: NativeState) => void>();
  /** The queue the app is known to have, compared by reference to tell our edits from its own. */
  private syncedQueue: Track[] | null = null;
  private helloPromise: Promise<NativeState> | null = null;
  /** Whether the app has a queue it can resume. */
  loaded = false;
  appVersion: string | null = null;

  constructor(bridge: NativeBridge) {
    this.bridge = bridge;
    bridge.onmessage = (event) => this.receive(JSON.parse(event.data));
  }

  /** What the app is doing right now. It may have been playing long before this page loaded. */
  hello(): Promise<NativeState> {
    this.helloPromise ??= this.request("hello").then((reply) => reply as NativeState);
    return this.helloPromise;
  }

  subscribe(listener: (state: NativeState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  play(queue: Track[], index: number, position = 0) {
    this.syncedQueue = queue;
    this.loaded = true;
    this.send("play", { queue, index, position, revision: ++this.revision });
  }

  /** Sends queue edits made on this page. Queues that came from the app are not sent back. */
  syncQueue(queue: Track[], index: number) {
    if (!this.loaded || queue === this.syncedQueue || queue.length === 0) return;
    this.syncedQueue = queue;
    this.send("edit", { queue, index, revision: ++this.revision });
  }

  setOptions(options: NativeOptions) {
    this.send("options", { ...options });
  }

  resume() {
    this.send("resume");
  }

  pause() {
    this.send("pause");
  }

  next() {
    this.send("next");
  }

  previous() {
    this.send("previous");
  }

  seek(position: number) {
    this.send("seek", { position });
  }

  /** Looks for a new version of the Android app now, and says so if there is none. */
  checkForUpdate() {
    this.send("check-update");
  }

  /** Colours the phone's status and navigation bars to match the page. */
  setBars(color: string, dark: boolean) {
    this.send("bars", { color, dark });
  }

  /** Makes the app's copies of downloaded songs match the downloads in this page. */
  async syncDownloads(ids: Set<string>, read: (id: string) => Promise<Blob | undefined>) {
    const { ids: copied = [] } = await this.request("offline-list");
    for (const id of copied) {
      if (!ids.has(id)) await this.request("offline-delete", { id });
    }
    const have = new Set(copied);
    for (const id of ids) {
      if (have.has(id)) continue;
      const blob = await read(id);
      if (blob) await this.copyDownload(id, blob);
    }
  }

  /** Gives the app its own copy of a song. An earlier copy is used until this one is complete. */
  async copyDownload(id: string, blob: Blob) {
    let ok = (await this.request("offline-begin", { id })).ok;
    for (let start = 0; ok && start < blob.size; start += CHUNK_BYTES) {
      const data = await toBase64(blob.slice(start, start + CHUNK_BYTES));
      ok = (await this.request("offline-chunk", { id, data })).ok;
    }
    // An unfinished copy is ignored by the app and started again next time
    if (ok) await this.request("offline-finish", { id });
  }

  async saveFile(name: string, blob: Blob) {
    await this.request("save-file", { name, mime: blob.type, data: await toBase64(blob) });
  }

  private receive(message: { type: string; reply?: number } & Reply) {
    if (message.type === "state") this.receiveState(message as unknown as NativeState);
    if (message.reply !== undefined) {
      this.requests.get(message.reply)?.(message);
      this.requests.delete(message.reply);
    }
  }

  private receiveState(state: NativeState) {
    // A fresh page starts counting at 0 while the app may be further along
    if (this.revision === 0) this.revision = state.revision;
    // Sent before the app saw our latest command, so its song and queue are out of date
    if (state.revision < this.revision) return;
    this.loaded = state.index >= 0;
    this.appVersion = state.appVersion ?? this.appVersion;
    if (state.queue) this.syncedQueue = state.queue;
    for (const listener of this.listeners) listener(state);
  }

  private request(type: string, body: object = {}): Promise<Reply> {
    const request = this.nextRequest++;
    return new Promise((resolve) => {
      this.requests.set(request, resolve);
      this.send(type, { ...body, request });
    });
  }

  private send(type: string, body: object = {}) {
    this.bridge.postMessage(JSON.stringify({ type, ...body }));
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

let player: NativePlayer | null = null;

/** The Android app's player, or null in a normal browser. */
export function getNativePlayer(): NativePlayer | null {
  if (player || typeof window === "undefined") return player;
  const bridge = (window as { PulseNative?: NativeBridge }).PulseNative;
  if (bridge) player = new NativePlayer(bridge);
  return player;
}
