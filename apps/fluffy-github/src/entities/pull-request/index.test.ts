import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, approvers, clock, inGroup, inPeriod, isStale, matches, pullUrl, sections, status, type PullRequest } from "./index.ts";

const pull: PullRequest = {
  number: 7, title: "Fix refund", url: "https://github.com/acme/app/pull/7", isDraft: false,
  state: "OPEN", reviewDecision: null, viewerLatestReview: null, viewerCommented: false,
  createdAt: "2026-12-27T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z", headRefOid: "abc", author: { login: "kim" }, repository: { nameWithOwner: "acme/app" },
};

test("a pull request without a group is unsorted", () => {
  assert.ok(inGroup(pull, "unsorted") && inGroup(pull, "all") && !inGroup(pull, "now"));
  assert.ok(inGroup({ ...pull, sorted: { group: "now", note: "" } }, "now"));
});

test("every word of the query must match somewhere", () => {
  assert.ok(matches(pull, "") && matches(pull, "ACME refund") && matches(pull, "#7 kim"));
  assert.ok(!matches(pull, "acme payment"));
});

test("a document is stale once its pull request changed after it", () => {
  const time = Date.parse(pull.updatedAt);
  assert.ok(!isStale(pull) && !isStale({ ...pull, document: time + 1 }) && isStale({ ...pull, document: time - 1 }));
});

test("ago rounds down to the largest unit", () => {
  const now = Date.parse(pull.updatedAt);
  assert.equal(ago("2026-12-27T23:59:40Z", now), "방금");
  assert.equal(ago("2026-12-27T23:01:00Z", now), "59분 전");
  assert.equal(ago("2026-12-27T00:01:00Z", now), "23시간 전");
  assert.equal(ago("2026-12-20T00:00:00Z", now), "8일 전");
});

test("sections keep the order of the list", () => {
  const other = { ...pull, number: 8, author: { login: "lee" }, repository: { nameWithOwner: "acme/web" } };
  const list = [other, pull, { ...other, number: 9 }];
  const shape = (grouping: "repository" | "author") => sections(list, grouping).map(item => [item.name, item.pulls.map(found => found.number)]);
  assert.deepEqual(shape("repository"), [["acme/web", [8, 9]], ["acme/app", [7]]]);
  assert.deepEqual(shape("author"), [["lee", [8, 9]], ["kim", [7]]]);
});

test("time sections split at local midnight", () => {
  const now = new Date(2026, 11, 28, 9).getTime();
  const at = (day: number, hour: number) => ({ ...pull, updatedAt: new Date(2026, 11, day, hour).toISOString() });
  const names = (item: PullRequest) => sections([item], "time", now)[0].name;
  assert.deepEqual([at(28, 0), at(27, 23), at(26, 23), at(21, 0), at(20, 23), at(-10, 0)].map(names),
    ["오늘", "어제", "지난 7일", "지난 7일", "지난 30일", "더 오래전"]);
});

test("the end of a pull request outranks its review", () => {
  assert.equal(status(pull), "waiting");
  assert.equal(status({ ...pull, reviewDecision: "APPROVED" }), "approved");
  assert.equal(status({ ...pull, reviewDecision: "CHANGES_REQUESTED" }), "changes");
  assert.equal(status({ ...pull, reviewDecision: "APPROVED", isDraft: true }), "draft");
  assert.equal(status({ ...pull, reviewDecision: "APPROVED", state: "MERGED" }), "merged");
  assert.equal(status({ ...pull, state: "CLOSED" }), "closed");
  assert.ok(!inGroup({ ...pull, state: "MERGED" }, "unsorted"));
});

test("those who approve are the ones whose last decision is an approval", () => {
  const reviews = ["kim APPROVED", "lee APPROVED", "park CHANGES_REQUESTED", "choi COMMENTED", "jung DISMISSED", "kim COMMENTED", "lee CHANGES_REQUESTED", "park APPROVED", "kim APPROVED"]
    .map(item => item.split(" ")).map(([author, state]) => ({ author, state }));
  assert.deepEqual(approvers(reviews), ["kim", "park"]);
});

test("links into a pull request lead to it, other links do not", () => {
  for (const rest of ["", "/files#diff-1", "#issuecomment-2", "?w=1"]) assert.equal(pullUrl(pull.url + rest), pull.url);
  for (const link of ["https://github.com/acme/app/issues/7", "https://github.com/acme/app/pull/7abc", "https://evil.example/https://github.com/acme/app/pull/7", "#7"]) assert.equal(pullUrl(link), null);
});

test("a time of another year shows its year", () => {
  const now = new Date(2026, 11, 28).getTime();
  assert.equal(clock(new Date(2026, 0, 5, 9, 3).toISOString(), now), "1/5 09:03");
  assert.equal(clock(new Date(2025, 11, 24, 15, 56).toISOString(), now), "25/12/24 15:56");
});

test("a period goes by the last change, and both chosen days are included", () => {
  const now = new Date("2026-12-28T12:00").getTime();
  const at = (time: string) => ({ updatedAt: new Date(time).toISOString() }) as PullRequest;
  assert.ok(inPeriod(at("2020-01-01T00:00"), "all", "", "", now));
  assert.ok(inPeriod(at("2026-12-27T12:00"), "day", "", "", now));
  assert.ok(!inPeriod(at("2026-12-27T11:59"), "day", "", "", now));
  assert.ok(inPeriod(at("2026-12-22T00:00"), "week", "", "", now));
  assert.ok(!inPeriod(at("2026-12-21T00:00"), "week", "", "", now));
  assert.ok(inPeriod(at("2026-12-01T00:00"), "month", "", "", now));
  assert.ok(!inPeriod(at("2026-11-20T00:00"), "month", "", "", now));
  const range = (time: string, from: string, to: string) => inPeriod(at(time), "range", from, to, now);
  assert.ok(range("2026-12-10T00:00", "2026-12-10", "2026-12-12"));
  assert.ok(range("2026-12-12T23:59", "2026-12-10", "2026-12-12"));
  assert.ok(!range("2026-12-09T23:59", "2026-12-10", "2026-12-12"));
  assert.ok(!range("2026-12-13T00:00", "2026-12-10", "2026-12-12"));
  assert.ok(range("2020-01-01T00:00", "", "2026-12-12"));
  assert.ok(range("2026-12-28T00:00", "", ""));
});
