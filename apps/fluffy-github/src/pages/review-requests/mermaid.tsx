import { useEffect, useId, useState } from "react";

// Loaded with the first chart: it is larger than the rest of the app.
let library: Promise<typeof import("mermaid")["default"]> | undefined;
const load = () => library ??= import("mermaid").then(({ default: mermaid }) => {
  // The text comes from other people: "strict" encodes HTML and drops click handlers.
  mermaid.initialize({
    startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: "neutral",
    // The app's own size. Some diagrams read the first, the others the second; both are 16px otherwise.
    fontSize: 13, themeVariables: { fontSize: "13px" },
  });
  return mermaid;
});

export const drawMermaid = async (id: string, text: string) => (await (await load()).render(id, text)).svg;

/** A Mermaid chart at its own size, scrolled when wide. Its source stays when it cannot be drawn. */
export function Mermaid({ text }: { text: string }) {
  const id = `mermaid-${useId().replace(/\W/g, "")}`;
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    // The agent may still be writing it.
    const timer = setTimeout(() => drawMermaid(id, text).then(
      drawn => { if (current) { setSvg(drawn); setError(""); } },
      reason => { if (current) { setSvg(""); setError(reason instanceof Error ? reason.message : String(reason)); } },
    ), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [id, text]);

  if (!svg) return <>
    <pre><code>{text}</code></pre>
    {error && <p className="chat-note" title={error}>Mermaid 차트를 그리지 못해 원문을 표시합니다.</p>}
  </>;
  const width = /max-width:\s*([\d.]+)px/.exec(svg)?.[1];
  return <div className="mermaid-chart"><div style={{ minWidth: width && `${width}px` }} dangerouslySetInnerHTML={{ __html: svg }} /></div>;
}
