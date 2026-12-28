import assert from "node:assert/strict";
import { test } from "node:test";
import { diffLines, fileTree, type FileTree } from "./diff.ts";

test("each line carries its number before and after, and every hunk starts anew", () => {
  const lines = diffLines("@@ -1,2 +1,3 @@ head\n a\n-b\n+c\n+@@ -9 +9 @@\n@@ -10 +11 @@\n--- x\n\\ No newline at end of file\n+y");
  assert.deepEqual(lines.map(line => [line.kind, line.old, line.new]), [
    ["hunk", undefined, undefined], ["same", 1, 1], ["del", 2, undefined], ["add", undefined, 2], ["add", undefined, 3],
    ["hunk", undefined, undefined], ["del", 10, undefined], ["note", undefined, undefined], ["add", undefined, 11],
  ]);
});

test("files are put in folders, and a folder with only a folder shares its line", () => {
  const drawn = (nodes: FileTree[]): unknown[] => nodes.map(({ name, file, children }) => file ?? [name, ...drawn(children)]);
  assert.deepEqual(drawn(fileTree(["README.md", "apps/web/src/a.ts", "apps/web/src/lib/b.ts", "apps/web/src/c.ts", "src/x/y.ts"])),
    [0, ["apps/web/src", 1, ["lib", 2], 3], ["src/x", 4]]);
  // A file replaced by a folder of the same name.
  assert.deepEqual(drawn(fileTree(["a", "a/b"])), [0, ["a", 1]]);
  assert.deepEqual(fileTree([]), []);
});
