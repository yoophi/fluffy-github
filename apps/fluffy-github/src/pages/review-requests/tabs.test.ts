import assert from "node:assert/strict";
import { test } from "node:test";
import { activeTab, closeOthers, closeTab, follow, move, moveTab, noTabs, openTab, shownIn, type Tabs } from "./tabs.ts";

const shown = (tabs: Tabs) => tabs.list.map(shownIn);
const active = (tabs: Tabs) => { const tab = activeTab(tabs); return tab && shownIn(tab); };
const abc = ["a", "b", "c"].reduce(openTab, noTabs);

test("each pull request gets one tab", () => {
  assert.deepEqual([shown(abc), active(abc)], [["a", "b", "c"], "c"]);
  const again = openTab(abc, "a");
  assert.deepEqual([shown(again), active(again)], [["a", "b", "c"], "a"]);
});

test("links are followed inside the active tab, back and forward", () => {
  const there = follow(follow(openTab(abc, "b"), "x"), "y");
  assert.deepEqual(shown(there), ["a", "y", "c"]);
  const back = move(there, -1);
  assert.equal(active(back), "x");
  assert.equal(active(move(back, 1)), "y");
  assert.equal(active(move(move(move(back, -1), -1), -1)), "b");
  // A new link after "back" replaces what was ahead.
  assert.equal(active(move(follow(back, "z"), 1)), "z");
});

test("closing a tab moves to a neighbour only when it was active", () => {
  assert.equal(active(closeTab(openTab(abc, "b"), 2)), "c");
  assert.equal(active(closeTab(abc, 3)), "b");
  assert.equal(active(closeTab(abc, 1)), "c");
  assert.equal(active([1, 2, 3].reduce(closeTab, abc)), undefined);
});

test("closing the others leaves one tab, shown", () => {
  const left = closeOthers(abc, 2);
  assert.deepEqual([shown(left), active(left)], [["b"], "b"]);
});

test("a dragged tab takes the place of the one it is over", () => {
  assert.deepEqual(shown(moveTab(abc, 1, 2)), ["b", "a", "c"]);
  assert.deepEqual(shown(moveTab(abc, 1, 3)), ["b", "c", "a"]);
  assert.deepEqual(shown(moveTab(abc, 3, 1)), ["c", "a", "b"]);
  assert.equal(active(moveTab(abc, 1, 3)), "c");
});
