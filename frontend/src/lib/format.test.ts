import assert from "node:assert/strict";
import { test } from "node:test";
import { songTitle } from "./format.ts";

test("drops the film from a title and nothing else", () => {
  assert.equal(songTitle('Tu Mil Jaaye (From "KING")'), "Tu Mil Jaaye");
  assert.equal(songTitle("The End Of The World (From “Avengers: Doomsday”)"), "The End Of The World");
  assert.equal(songTitle("Do I Wanna Know?"), "Do I Wanna Know?");
  assert.equal(songTitle("Letter (From Me to You)"), "Letter (From Me to You)");
});
