type Node = { type: string; value?: string; url?: string; children?: Node[] };

const reference = /(?<![\w/#&.-])([\w.-]+\/[\w.-]+)?#(\d+)\b/g;

function split(text: string, repository?: string): Node[] {
  const nodes: Node[] = [];
  let end = 0;
  for (const found of text.matchAll(reference)) {
    const target = found[1] ?? repository;
    if (!target) continue;
    nodes.push({ type: "text", value: text.slice(end, found.index) },
      { type: "link", url: `https://github.com/${target}/pull/${found[2]}`, children: [{ type: "text", value: found[0] }] });
    end = found.index + found[0].length;
  }
  return [...nodes, { type: "text", value: text.slice(end) }].filter(node => node.type !== "text" || node.value);
}

/**
 * Remark plugin: `#12` (in `repository`) and `owner/name#12` become links, as on GitHub. Code and links stay as they are.
 * GitHub shares the numbers between pull requests and issues, so a link may lead to an issue.
 */
export function pullReferences({ repository }: { repository?: string }) {
  return function visit(node: Node) {
    if (!node.children || node.type === "link" || node.type === "linkReference") return;
    node.children.forEach(visit);
    node.children = node.children.flatMap(child => child.type === "text" ? split(child.value ?? "", repository) : [child]);
  };
}
