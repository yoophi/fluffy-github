import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Gherkin } from "./gherkin";
import { drawMermaid } from "./mermaid";

// Labels must wrap as they did in the window, where they were measured.
const style = `.mermaid-chart { margin: 0 0 14px; overflow-x: auto; line-height: 1.5; overflow-wrap: normal; word-break: normal; }
.gherkin { margin: 0 0 14px; padding: 12px 16px; border: 1px solid #d8d8cb; border-left: 3px solid #244f42; border-radius: 6px; background: #fff; font-size: 14px; }
.gherkin > * { margin: 3px 0 3px 28px; }
.gherkin > [data-level="feature"] { margin: 0 0 6px; font-size: 16px; font-weight: 650; }
.gherkin > [data-level="scenario"] { margin: 14px 0 4px 14px; font-weight: 600; break-after: avoid; }
.gherkin > [data-level="examples"] { margin-top: 10px; font-weight: 600; break-after: avoid; }
.gherkin > :is([data-level="tags"], [data-level="comment"], [data-level="text"]) { margin-left: 14px; color: #545f54; font-size: 12px; }
.gherkin > [data-level="tags"] { margin-top: 16px; break-after: avoid; }
.gherkin > [data-level="tags"] + [data-level="scenario"] { margin-top: 0; }
.gherkin > table { width: calc(100% - 28px); margin-bottom: 10px; }
.gherkin b { color: #244f42; }
.gherkin var { color: #78561d; font-style: normal; font-weight: 600; }
.gherkin th { background: #eae8de; }
.gherkin td { white-space: pre-wrap; }
@media print { .mermaid-chart svg { min-width: 0 !important; } }`;

/** The document with its Mermaid and Gherkin blocks drawn. It is shown where no script runs, so they are drawn before. */
export async function drawCharts(html: string) {
  const page = new DOMParser().parseFromString(html, "text/html");
  const blocks = new Set([...page.querySelectorAll("pre.mermaid, code.language-mermaid")].map(found => found.closest("pre") ?? found));
  const features = page.querySelectorAll("code.language-gherkin, code.language-feature, code.language-cucumber");
  if (!blocks.size && !features.length) return html;
  page.head.append(Object.assign(page.createElement("style"), { textContent: style }));
  for (const feature of features) {
    (feature.closest("pre") ?? feature).outerHTML = renderToStaticMarkup(createElement(Gherkin, { text: feature.textContent ?? "" }));
  }
  let count = 0;
  for (const block of blocks) {
    // An unescaped line break in a label was read as a tag.
    block.querySelectorAll("br").forEach(tag => tag.replaceWith("<br/>"));
    try {
      const chart = page.createElement("div");
      chart.className = "mermaid-chart";
      chart.innerHTML = await drawMermaid(`document-chart-${count++}`, block.textContent ?? "");
      const svg = chart.querySelector("svg");
      if (svg) svg.style.minWidth = svg.style.maxWidth;
      block.replaceWith(chart);
      chart.closest("details")?.setAttribute("open", "");
    } catch (reason) {
      console.warn("Could not draw a chart; its source stays.", reason);
    }
  }
  return `<!doctype html>\n${page.documentElement.outerHTML}`;
}
