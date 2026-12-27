import assert from "node:assert/strict";
import { test } from "node:test";
import { coverKey, setSavedCovers, songWithCover } from "./saved-covers.ts";

test("knows a picture in any size", () => {
  assert.equal(coverKey("https://c.saavncdn.com/1/A-150x150.jpg"), coverKey("https://c.saavncdn.com/1/A-500x500.jpg"));
  assert.equal(
    coverKey("https://lh3.googleusercontent.com/abc=w120-h120-l90-rj"),
    coverKey("https://lh3.googleusercontent.com/abc=w600-h600-l90-rj")
  );
  assert.equal(
    coverKey("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=x"),
    coverKey("https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg")
  );
  assert.notEqual(coverKey("https://c.saavncdn.com/1/A-150x150.jpg"), coverKey("https://c.saavncdn.com/1/B-150x150.jpg"));
});

test("finds the downloaded song that has a cover", () => {
  setSavedCovers([
    { id: "s1", source: "saavn", image: "https://c.saavncdn.com/1/A-500x500.jpg" },
    { id: "dQw4w9WgXcQ", source: "youtube", image: "https://lh3.googleusercontent.com/abc=w120-h120" },
  ]);
  assert.equal(songWithCover("https://c.saavncdn.com/1/A-150x150.jpg"), "s1");
  assert.equal(songWithCover("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"), "dQw4w9WgXcQ");
  assert.equal(songWithCover("https://c.saavncdn.com/1/B-150x150.jpg"), "");
  assert.equal(songWithCover(""), "");
});
