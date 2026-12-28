import assert from "node:assert/strict";
import { test } from "node:test";
import { pullReferences } from "./references.ts";

const text = (value: string) => ({ type: "text", value });

/** The addresses linked in one paragraph, and its whole text. */
function links(value: string, repository?: string) {
  const root = { type: "root", children: [{ type: "paragraph", children: [text(value)] }] };
  pullReferences({ repository })(root);
  const nodes = root.children[0].children as { value?: string; url?: string; children?: { value: string }[] }[];
  assert.equal(nodes.map(node => node.value ?? node.children![0].value).join(""), value);
  return nodes.flatMap(node => node.url ?? []);
}

test("references become links in the same or the named repository", () => {
  assert.deepEqual(links("#12 다음 (#3), a/b.c#4를 봅니다", "acme/app"),
    ["https://github.com/acme/app/pull/12", "https://github.com/acme/app/pull/3", "https://github.com/a/b.c/pull/4"]);
});

test("without a repository only the full form is a link", () => {
  assert.deepEqual(links("#12 a/b#4"), ["https://github.com/a/b/pull/4"]);
});

test("colours, anchors and words with a number are not references", () => {
  assert.deepEqual(links("#12ab &#39; x#5 ##6 https://x.y/z#7 # 8", "acme/app"), []);
});

test("code and existing links are left alone", () => {
  const link = { type: "link", url: "https://x.y", children: [text("#1")] };
  const code = { type: "inlineCode", value: "#2" };
  const root = { type: "paragraph", children: [link, code] };
  pullReferences({ repository: "acme/app" })(root);
  assert.deepEqual(root.children, [{ type: "link", url: "https://x.y", children: [text("#1")] }, { type: "inlineCode", value: "#2" }]);
});
