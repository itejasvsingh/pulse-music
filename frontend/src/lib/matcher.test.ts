import assert from "node:assert/strict";
import test from "node:test";
import {
  isExactTrackMatch,
  isStrictTrackMatch,
  normalizeTrackText,
} from "./matcher.ts";

test("normalizeTrackText strips official/lyrics/feat tags", () => {
  assert.equal(
    normalizeTrackText("Kesariya (Official Video) feat. Arijit Singh"),
    "kesariya arijit singh"
  );
  assert.equal(
    normalizeTrackText("Blinding Lights [Official Audio] (Lyrics)"),
    "blinding lights"
  );
  assert.equal(
    normalizeTrackText("Starboy ft. Daft Punk (Official Music Video)"),
    "starboy daft punk"
  );
});

test("isStrictTrackMatch accepts close match within +-5s", () => {
  assert.equal(
    isStrictTrackMatch(
      { title: "Kesariya", artist: "Pritam, Arijit Singh", duration: 268 },
      "Kesariya (Official Video)",
      "Arijit Singh",
      272
    ),
    true
  );
});

test("isStrictTrackMatch rejects different song with similar title", () => {
  assert.equal(
    isStrictTrackMatch(
      { title: "Kesariya Tera Ishq Hai Piya Remix", artist: "DJ X", duration: 210 },
      "Kesariya",
      "Arijit Singh",
      268
    ),
    false
  );
  assert.equal(
    isStrictTrackMatch(
      { title: "Another Love Song", artist: "Arijit Singh", duration: 268 },
      "Kesariya",
      "Arijit Singh",
      268
    ),
    false
  );
});

test("isStrictTrackMatch enforces +-5s duration rule", () => {
  assert.equal(
    isStrictTrackMatch(
      { title: "Starboy", artist: "The Weeknd", duration: 230 },
      "Starboy",
      "The Weeknd",
      235
    ),
    true
  );
  assert.equal(
    isStrictTrackMatch(
      { title: "Starboy", artist: "The Weeknd", duration: 230 },
      "Starboy",
      "The Weeknd",
      236
    ),
    false
  );
});

test("isExactTrackMatch requires equal normalized title, shared artist token, and +-5s duration", () => {
  assert.equal(
    isExactTrackMatch(
      { title: "Love", artist: "Taylor Swift", duration: 200 },
      { title: "Love Story", artist: "Taylor Swift", duration: 200 }
    ),
    false
  );
  assert.equal(
    isExactTrackMatch(
      { title: "Kesariya", artist: "Arijit Singh", duration: 268 },
      { title: "Kesariya (Official Video)", artist: "Pritam, Arijit Singh", duration: 270 }
    ),
    true
  );
  assert.equal(
    isExactTrackMatch(
      { title: "Kesariya", artist: "Arijit Singh", duration: 268 },
      { title: "Kesariya", artist: "Arijit Singh", duration: 280 }
    ),
    false
  );
});
