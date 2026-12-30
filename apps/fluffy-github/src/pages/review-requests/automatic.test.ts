import assert from "node:assert/strict";
import { test } from "node:test";
import type { PullRequest } from "../../entities/pull-request/index.ts";
import { due, tasks, turnOn } from "./automatic.ts";

const [sort, write] = tasks;
const pull = (url: string, more: Partial<PullRequest> = {}) => ({ url, state: "OPEN", isDraft: false, reviewDecision: "REVIEW_REQUIRED", viewerLatestReview: null, ...more }) as PullRequest;
const urls = (pulls: PullRequest[]) => pulls.map(({ url }) => url);

test("only what comes in after a task is turned on is asked about", () => {
  const on = turnOn({}, ["sort"], [pull("old")]);
  assert.deepEqual(urls(due(sort, on, [pull("new"), pull("old")])), ["new"]);
  assert.deepEqual(due(write, on, [pull("new")]), []);
});

test("saving the settings again keeps what is waiting, and turning a task off forgets it", () => {
  const on = turnOn({}, ["sort"], [pull("old")]);
  assert.deepEqual(turnOn(on, ["sort", "write"], [pull("old"), pull("new")]), { sort: ["old"], write: ["old", "new"] });
  assert.deepEqual(turnOn(on, [], [pull("old")]), {});
});

test("a document is written only for one that waits for my review, a few at a time", () => {
  const on = { sort: [], write: [] };
  const pulls = [pull("draft", { isDraft: true }), pull("approved", { reviewDecision: "APPROVED" }), pull("mine", { viewerLatestReview: { state: "APPROVED" } }),
    pull("written", { document: 1 }), pull("merged", { state: "MERGED" }), pull("a"), pull("sorted", { sorted: { group: "now", note: "" } })];
  assert.deepEqual(urls(due(write, on, pulls)), ["a", "sorted"]);
  assert.deepEqual(urls(due(sort, on, pulls)), ["draft", "approved", "mine", "written", "a"]);
  assert.equal(due(write, on, Array.from({ length: 9 }, (_, i) => pull(String(i)))).length, 5);
});
