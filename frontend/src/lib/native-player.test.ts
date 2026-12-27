import assert from "node:assert/strict";
import { test } from "node:test";
import { NativePlayer, type NativeBridge, type NativeState } from "./native-player.ts";
import type { Track } from "./types.ts";

const track = (id: string): Track => ({
  id,
  source: "youtube",
  title: id,
  artist: "",
  album: "",
  image: "",
  duration: 100,
});

const state = (over: Partial<NativeState>): NativeState => ({
  revision: 0,
  index: 0,
  playing: true,
  loading: false,
  position: 0,
  duration: 100,
  repeat: "off",
  shuffle: false,
  rate: 1,
  sleep: null,
  error: null,
  ...over,
});

function setup(answer: (message: Record<string, unknown>) => object = () => ({ ok: true })) {
  const sent: Record<string, unknown>[] = [];
  const bridge: NativeBridge = {
    onmessage: null,
    postMessage(text) {
      const message = JSON.parse(text);
      sent.push(message);
      if (message.request) {
        queueMicrotask(() =>
          emit({ type: "reply", reply: message.request, ...answer(message) })
        );
      }
    },
  };
  const emit = (message: object) => bridge.onmessage?.({ data: JSON.stringify(message) });
  const player = new NativePlayer(bridge);
  const seen: NativeState[] = [];
  player.subscribe((s) => seen.push(s));
  return { player, sent, seen, state: (s: Partial<NativeState>) => emit({ type: "state", ...state(s) }) };
}

test("ignores states sent before the app handled the latest play command", () => {
  const app = setup();
  app.player.play([track("a"), track("b")], 1);
  app.state({ revision: 0, index: 0 });
  assert.equal(app.seen.length, 0);
  app.state({ revision: 1, index: 1 });
  assert.equal(app.seen[0].index, 1);
});

test("continues the app's numbering when the page reloads", () => {
  const app = setup();
  app.state({ revision: 7 });
  app.player.play([track("a")], 0);
  assert.equal(app.sent.at(-1)?.revision, 8);
});

test("sends our queue edits but never echoes the app's own queue", () => {
  const app = setup();
  const queue = [track("a")];
  app.player.syncQueue(queue, 0);
  assert.equal(app.sent.length, 0, "nothing is loaded yet");

  app.player.play(queue, 0);
  app.player.syncQueue(queue, 0);
  assert.equal(app.sent.length, 1, "the queue just played is already known");

  app.player.syncQueue([...queue, track("b")], 0);
  assert.equal(app.sent.at(-1)?.type, "edit");

  app.state({ revision: 2, queue: [track("a"), track("b"), track("radio")] });
  app.player.syncQueue(app.seen[0].queue!, 0);
  assert.equal(app.sent.length, 2);
});

test("copies missing downloads in order and removes deleted ones", async () => {
  const app = setup((m) => (m.type === "offline-list" ? { ids: ["old", "kept"] } : { ok: true }));
  const bytes = new Uint8Array(500 * 1024).map((_, i) => i % 251);
  await app.player.syncDownloads(new Set(["kept", "new"]), async () => new Blob([bytes]));
  assert.deepEqual(
    app.sent.map((m) => [m.type, m.id]),
    [
      ["offline-list", undefined],
      ["offline-delete", "old"],
      ["offline-begin", "new"],
      ["offline-chunk", "new"],
      ["offline-chunk", "new"],
      ["offline-finish", "new"],
    ]
  );
  const copied = Buffer.concat(
    app.sent.filter((m) => m.type === "offline-chunk").map((m) => Buffer.from(m.data as string, "base64"))
  );
  assert.ok(copied.equals(Buffer.from(bytes)));
});

test("does not mark a download finished when a piece fails", async () => {
  const app = setup((m) =>
    m.type === "offline-list" ? { ids: [] } : { ok: m.type !== "offline-chunk" }
  );
  await app.player.syncDownloads(new Set(["a"]), async () => new Blob(["x"]));
  assert.ok(!app.sent.some((m) => m.type === "offline-finish"));
});
