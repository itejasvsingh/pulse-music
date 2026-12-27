import assert from "node:assert/strict";
import { test } from "node:test";
import { waveformBars } from "./waveform.ts";

test("a song always gets the same waveform, and different songs differ", () => {
  assert.deepEqual(waveformBars("abc"), waveformBars("abc"));
  assert.notDeepEqual(waveformBars("abc"), waveformBars("abd"));
});

test("every bar is visible and fits", () => {
  for (const id of ["", "IKc2REl8", "dQw4w9WgXcQ"]) {
    const bars = waveformBars(id, 40);
    assert.equal(bars.length, 40);
    assert.ok(bars.every((bar) => bar > 0.1 && bar <= 1));
  }
});
