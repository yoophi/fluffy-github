export type GherkinBlock =
  | { kind: "title"; keyword: string; text: string; level: "feature" | "scenario" | "examples" }
  | { kind: "step"; keyword: string; text: string }
  | { kind: "table"; rows: string[][] }
  | { kind: "tags" | "comment" | "text" | "doc"; text: string };

const levels = [
  ["feature", /^(Feature|Rule|기능):\s*(.*)$/],
  ["examples", /^(Examples?|Scenarios|예):\s*(.*)$/],
  ["scenario", /^(Background|Scenario Outline|Scenario Template|Scenario|배경|시나리오 개요|시나리오):\s*(.*)$/],
] as const;
const step = /^(Given|When|Then|And|But|\*|조건|먼저|만일|만약|그러면|그리고|하지만|단)\s+(.*)$/;

/** `| a | b\|c |` as its cells; `\|`, `\\` and `\n` are the escapes Gherkin knows. */
const cells = (line: string) => [...line.replace(/^\||\|$/g, "").matchAll(/((?:\\.|[^|\\])*)(?:\||$)/g)]
  .slice(0, -1).map(([, cell]) => cell.trim().replace(/\\(.)/g, (_, escaped) => escaped === "n" ? "\n" : escaped));

/** Reads a feature line by line. A line it does not know stays as text, since the agent may still be writing. */
export function gherkinBlocks(source: string): GherkinBlock[] {
  const blocks: GherkinBlock[] = [];
  let doc: { kind: "doc"; text: string } | undefined;
  let indent = 0;
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (line.startsWith('"""')) {
      doc = doc ? undefined : { kind: "doc", text: "" };
      if (doc) blocks.push(doc);
      indent = raw.indexOf('"');
      continue;
    }
    if (doc) {
      doc.text += `${doc.text && "\n"}${raw.slice(Math.min(indent, raw.search(/\S|$/)))}`;
      continue;
    }
    if (!line) continue;
    const last = blocks.at(-1);
    if (line.startsWith("|")) {
      if (last?.kind === "table") last.rows.push(cells(line));
      else blocks.push({ kind: "table", rows: [cells(line)] });
      continue;
    }
    const title = levels.flatMap(([level, pattern]) => {
      const found = pattern.exec(line);
      return found ? [{ kind: "title" as const, level, keyword: found[1], text: found[2] }] : [];
    })[0];
    const found = step.exec(line);
    blocks.push(title ?? (found ? { kind: "step", keyword: found[1], text: found[2] }
      : { kind: line.startsWith("@") ? "tags" : line.startsWith("#") ? "comment" : "text", text: line }));
  }
  return blocks;
}
