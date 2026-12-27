import assert from "node:assert/strict";
import { test } from "node:test";
import { addRecentSearch, queryKey, type RecentSearch } from "./recent-searches.ts";

const query = (text: string): RecentSearch => ({
  key: queryKey(text), title: text, subtitle: "", target: { type: "query", query: text },
});
const artist: RecentSearch = { key: "artist:1", title: "The Weeknd", subtitle: "Artist", target: { type: "artist", id: "1" } };

test("the newest comes first, without repeats, up to eight", () => {
  let list: RecentSearch[] = [];
  for (const text of ["a", "b", "A ", "c", "d", "e", "f", "g", "h", "i"]) list = addRecentSearch(list, query(text));
  assert.deepEqual(list.map((s) => s.title), ["i", "h", "g", "f", "e", "d", "c", "A "]);
});

test("picking a result replaces the words typed to find it", () => {
  const list = addRecentSearch([query("weeknd"), query("khat")], artist, queryKey("Weeknd"));
  assert.deepEqual(list.map((s) => s.title), ["The Weeknd", "khat"]);
});
