import { separateDirectives } from "@yoophi/workbench-agent-chat";
import { GitPullRequest } from "lucide-react";
import type { ChatRow } from "../../features/agent-chat";
import { Markdown } from "./markdown";

export function PullMention({ mention }: { mention: { title: string } }) {
  return <span className="agent-mention"><GitPullRequest size={12} aria-hidden="true" /><span>{mention.title}</span></span>;
}

/** Messages and answers, for the phone and for a conversation that was stopped. */
export function ChatRows({ rows, openPull }: { rows: ChatRow[]; openPull: (url: string) => void }) {
  return rows.map(({ key, role, text, mentions }) => role === "agent" ? <Markdown key={key} text={separateDirectives(text)} openPull={openPull} />
    : <div key={key} className="agent-message-user">{mentions.map(mention => <PullMention key={mention.id} mention={mention} />)}{text}</div>);
}
