import assert from "node:assert/strict";
import test from "node:test";
import { generateJamRoomCode } from "./jam-room.ts";

test("generateJamRoomCode returns 8-character uppercase alphanumeric codes", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const code = generateJamRoomCode();
    assert.match(code, /^[A-Z0-9]{8}$/);
    seen.add(code);
  }
  assert.ok(seen.size >= 48);
});
