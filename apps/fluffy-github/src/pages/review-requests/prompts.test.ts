import assert from "node:assert/strict";
import { test } from "node:test";
import { recall, remember } from "./prompts.ts";

const caret = (value: string, start: number, end = start) => ({ value, selectionStart: start, selectionEnd: end });

test("a prompt sent again moves to the end, and the oldest are dropped", () => {
  assert.deepEqual(remember(["a", "b"], "a"), ["b", "a"]);
  const many = Array.from({ length: 50 }, (_, i) => String(i));
  assert.deepEqual(remember(many, "new"), [...many.slice(1), "new"]);
});

test("the arrows go through the prompts and back to the draft", () => {
  const prompts = ["a", "b"];
  assert.equal(recall(prompts, 2, -1, caret("", 0)), 1);
  assert.equal(recall(prompts, 1, -1, caret("b", 1)), 0);
  assert.equal(recall(prompts, 0, -1, caret("a", 1)), undefined);
  assert.equal(recall(prompts, 1, 1, caret("b", 1)), 2);
  assert.equal(recall(prompts, 2, 1, caret("", 0)), undefined);
  assert.equal(recall([], 0, -1, caret("", 0)), undefined);
});

test("inside the text the arrows move the caret", () => {
  assert.equal(recall(["a"], 1, -1, caret("one\ntwo", 7)), undefined);
  assert.equal(recall(["a"], 1, -1, caret("one\ntwo", 0)), 0);
  assert.equal(recall(["one\ntwo"], 0, -1, caret("one\ntwo", 5)), undefined);
  assert.equal(recall(["one\ntwo"], 0, 1, caret("one\ntwo", 2)), undefined);
  assert.equal(recall(["a"], 1, -1, caret("one", 0, 3)), undefined);
});
