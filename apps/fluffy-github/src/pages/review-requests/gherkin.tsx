import { gherkinBlocks } from "./gherkin-blocks";

/** `<parameter>` and "value" stand out from the sentence. */
const marked = (text: string) => text.split(/(<[^<>]+>|"[^"]*")/).map((part, index) => index % 2 ? <var key={index}>{part}</var> : part);

/** A Gherkin feature with its keywords set apart and its tables as tables. */
export function Gherkin({ text }: { text: string }) {
  return <div className="gherkin">
    {gherkinBlocks(text).map((block, index) => {
      if (block.kind === "title") return <p key={index} data-level={block.level}><b>{block.keyword}</b> {marked(block.text)}</p>;
      if (block.kind === "step") return <p key={index} data-level="step"><b>{block.keyword}</b> {marked(block.text)}</p>;
      if (block.kind === "doc") return <pre key={index}>{block.text}</pre>;
      if (block.kind !== "table") return <p key={index} data-level={block.kind}>{block.text}</p>;
      // Gherkin does not say whether a step's table has a header; most do, and Examples always does.
      const [head, ...rows] = block.rows;
      return <table key={index}>
        <thead><tr>{head.map((cell, at) => <th key={at}>{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row, at) => <tr key={at}>{row.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}</tbody>
      </table>;
    })}
  </div>;
}
