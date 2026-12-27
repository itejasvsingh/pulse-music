import assert from "node:assert/strict";
import { test } from "node:test";
import { freeToLoad, isOldDownload, upgradeSize } from "./download-upgrade.ts";

const minutes = (n: number, kbps: number) => ({ source: "saavn" as const, duration: n * 60, sizeBytes: (n * 60 * kbps * 1000) / 8 });

test("only old Saavn downloads need another copy", () => {
  assert.equal(isOldDownload(minutes(4, 165)), true);
  assert.equal(isOldDownload(minutes(4, 330)), false);
  assert.equal(isOldDownload({ ...minutes(4, 130), source: "youtube" }), false);
  // Saavn has nothing better, so don't look every time
  assert.equal(isOldDownload({ ...minutes(4, 165), bestAudio: true }), false);
  assert.equal(isOldDownload({ ...minutes(4, 165), duration: 0 }), false);
  // A large cover must not make a short old song look new
  assert.equal(isOldDownload({ ...minutes(2, 165), sizeBytes: minutes(2, 165).sizeBytes + 300_000 }), true);
});

test("never uses mobile data without asking", () => {
  assert.equal(freeToLoad({ type: "wifi" }, true), "yes");
  assert.equal(freeToLoad({ type: "cellular" }, true), "no");
  assert.equal(freeToLoad({ type: "unknown" }, true), "no");
  assert.equal(freeToLoad({ type: "wifi", saveData: true }, true), "no");
  assert.equal(freeToLoad(undefined, true), "ask");
  assert.equal(freeToLoad({}, false), "yes");
});

test("estimates how much there is to load", () => {
  assert.equal(Math.round(upgradeSize([{ duration: 180 }, { duration: 240 }]) / 1e6), 17);
});
