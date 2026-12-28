export type FileDiff = {
  path: string;
  /** Its path before a rename. */
  from: string | null;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  /** GitHub leaves it out for binary and very large files. */
  patch: string | null;
};

export type DiffLine = { kind: "hunk" | "add" | "del" | "same" | "note"; text: string; old?: number; new?: number };

/** The lines of one file's patch with their line numbers before and after. */
export function diffLines(patch: string): DiffLine[] {
  let before = 0;
  let after = 0;
  return patch.split("\n").map(text => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      return { kind: "hunk", text };
    }
    if (text.startsWith("+")) return { kind: "add", text, new: after++ };
    if (text.startsWith("-")) return { kind: "del", text, old: before++ };
    // "\ No newline at end of file"
    if (text.startsWith("\\")) return { kind: "note", text };
    return { kind: "same", text, old: before++, new: after++ };
  });
}

/** A folder, or a file with its place in the list. */
export type FileTree = { name: string; file?: number; children: FileTree[] };

/** The files as folders, in the order given. Folders that hold only one folder share its line. */
export function fileTree(paths: string[]): FileTree[] {
  const root: FileTree = { name: "", children: [] };
  paths.forEach((path, file) => {
    const folders = path.split("/");
    const name = folders.pop()!;
    let at = root;
    for (const folder of folders) {
      let next = at.children.find(child => child.file === undefined && child.name === folder);
      if (!next) at.children.push(next = { name: folder, children: [] });
      at = next;
    }
    at.children.push({ name, file, children: [] });
  });
  const joined = (node: FileTree): FileTree => {
    const [only, ...others] = node.children;
    if (only && !others.length && only.file === undefined) return joined({ ...only, name: `${node.name}/${only.name}` });
    return { ...node, children: node.children.map(joined) };
  };
  return root.children.map(joined);
}
