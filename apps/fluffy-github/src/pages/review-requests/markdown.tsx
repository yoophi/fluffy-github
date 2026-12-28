import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { pullUrl } from "../../entities/pull-request";
import type { Images } from "../../entities/pull-request/images";
import { pullReferences } from "../../entities/pull-request/references";
import { Gherkin } from "./gherkin";
import { Mermaid } from "./mermaid";

/** Outside `Markdown`, so that a drawn chart stays while the rest of an answer arrives. */
function CodeBlock({ children }: { children?: ReactNode }) {
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : undefined;
  const language = /^language-(\w+)$/.exec(code?.className ?? "")?.[1].toLowerCase();
  const text = String(code?.children ?? "");
  if (language === "mermaid") return <Mermaid text={text} />;
  if (language === "gherkin" || language === "feature" || language === "cucumber") return <Gherkin text={text} />;
  if (language === "directive") return <p className="directive">{text.trim()}</p>;
  return <pre>{children}</pre>;
}

/**
 * Markdown from GitHub or the agent. The window loads images from GitHub only: those in `images`. Others become links.
 * A relative link would leave the app's own page, so only full addresses are links.
 * `#12` is a link when `repository` says whose number it is.
 * A code block marked `gherkin` is shown as a feature, and `mermaid` as a chart.
 * A link to a pull request opens it in the app, with ⌘ in a new tab; other links open in the browser.
 */
export function Markdown({ text, repository, images = {}, openPull }: { text: string; repository?: string; images?: Images; openPull: (url: string, newTab: boolean) => void }) {
  const source = text.replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, "![]($1)");
  return <div className="markdown">
    <ReactMarkdown skipHtml remarkPlugins={[remarkGfm, [pullReferences, { repository }]]} components={{
      a: ({ children, href = "" }) => {
        if (!/^https?:/.test(href)) return <span>{children}</span>;
        const pull = pullUrl(href);
        return <a href={href} onClick={event => {
          if (!pull) return;
          event.preventDefault();
          openPull(pull, event.metaKey);
        }}>{children}</a>;
      },
      pre: CodeBlock,
      img: ({ src, alt }) => {
        const image = images[String(src)];
        return <a href={String(src)}>{image ? <img src={image.src} width={image.width} alt={alt || "이미지"} /> : `이미지${alt && `: ${alt}`}`}</a>;
      },
    }}>{source}</ReactMarkdown>
  </div>;
}
