import { IconButton, Select } from "@yoophi/app-kit-react";
import { agentState, separateDirectives, type Agent, type Mention } from "@yoophi/workbench-agent-chat";
import { AgentThread, sendOnEnter, useAutosize } from "@yoophi/workbench-agent-chat/ui";
import { ArrowUp, GitPullRequest, SquarePen, Wrench, X } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { chatRows, notePattern } from "../../features/agent-chat";
import { ChatRows, PullMention } from "./chat-rows";
import { Markdown } from "./markdown";
import { recall, remember } from "./prompts";

const toolsKey = "fluffy-github.tools";
const promptsKey = "fluffy-github.prompts";

/** `attached` are the pull requests the next message is about. */
export function AgentChat({ agent, attached, detach, restart, openPull }: {
  agent: Agent; attached: Mention[]; detach: () => void; restart: () => void; openPull: (url: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [showTools, setShowTools] = useState(() => localStorage.getItem(toolsKey) === "on");
  const [prompts, setPrompts] = useState<string[]>(() => JSON.parse(localStorage.getItem(promptsKey) ?? "[]"));
  /** The prompt shown in the input, and the draft that waits meanwhile. */
  const recalled = useRef({ at: prompts.length, draft: "" });
  const input = useRef<HTMLTextAreaElement>(null);
  const { session } = agent;
  // After a stop, until the next session tells the conversation again.
  const told = !!session?.events.some(({ event }) => event.type === "userMessage");
  const earlier = useMemo(() => told ? [] : chatRows({ sessions: agent.sessions, queue: [] }), [told, agent.sessions.length]);
  useAutosize(input, draft);

  async function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    const sent = remember(prompts, text);
    setPrompts(sent);
    localStorage.setItem(promptsKey, JSON.stringify(sent));
    recalled.current.at = sent.length;
    if (!(await agent.submit(text, attached))) setDraft(current => current || text);
  }

  function recallOnArrow(event: KeyboardEvent<HTMLTextAreaElement>) {
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!by || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const { at } = recalled.current;
    const next = recall(prompts, at, by, event.currentTarget);
    if (next === undefined) return;
    event.preventDefault();
    if (at === prompts.length) recalled.current.draft = draft;
    recalled.current.at = next;
    setDraft(prompts[next] ?? recalled.current.draft);
  }

  return (
    <section className="chat" aria-label="에이전트 대화">
      <header className="chat-head">
        <Select aria-label="에이전트와 모델" disabled={!agent.agent} value={JSON.stringify([agent.agent?.id, agent.model])}
          onChange={event => {
            const [id, model] = JSON.parse(event.target.value);
            agent.select({ agent: id, model });
          }}>
          {!agent.agent && <option>에이전트</option>}
          {agent.agents.map(item => (
            <optgroup key={item.id} label={item.label}>
              {[{ id: "", label: `${item.label} 기본 모델` }, ...(item.models ?? [])].map(model =>
                <option key={model.id} value={JSON.stringify([item.id, model.id])}>{model.label}</option>)}
            </optgroup>
          ))}
        </Select>
        <span className="chat-state" role="status">{agentState(agent)}</span>
        <IconButton aria-label="새 대화" title="새 대화" onClick={restart}><SquarePen size={16} /></IconButton>
      </header>
      <AgentThread agent={agent} intro={notePattern} showTools={showTools} Mention={PullMention}
        answer={text => <Markdown text={separateDirectives(text)} openPull={openPull} />}
        toolsUnavailable="이 에이전트는 앱의 목록과 문서를 고칠 수 없습니다. 다른 에이전트를 고르세요.">
        <ChatRows rows={earlier} openPull={openPull} />
        {!session && !agent.queue.length && !earlier.length && <p className="agent-thread-note">분류, 문서, 리뷰 초안을 맡기거나 바로 물어보세요. 승인과 댓글은 확인을 받은 뒤에만 올립니다.</p>}
      </AgentThread>
      {agent.error && <p className="error" role="alert">{agent.error}</p>}
      <form className="chat-input" onSubmit={event => { event.preventDefault(); void send(); }}>
        <div className="chat-options">
          {attached.length > 0 && <span className="agent-mention" title={attached.map(item => item.title).join("\n")}>
            <GitPullRequest size={12} aria-hidden="true" /><span>{attached.length > 1 ? `PR ${attached.length}건` : attached[0].title}</span>
            <button type="button" aria-label="대화에서 빼기" title="대화에서 빼기" onClick={() => { detach(); input.current?.focus(); }}><X size={12} /></button>
          </span>}
          <button type="button" className="chat-toggle" aria-pressed={showTools} title="에이전트가 쓴 도구와 결과를 대화에 표시합니다"
            onClick={() => { setShowTools(!showTools); localStorage.setItem(toolsKey, showTools ? "off" : "on"); }}><Wrench size={12} aria-hidden="true" />도구 호출</button>
        </div>
        <div>
          <textarea ref={input} rows={1} value={draft} aria-label="에이전트에게 보낼 메시지" disabled={!agent.agent}
            placeholder={agent.agent ? "PR에 대해 물어보세요" : agent.loading ? "에이전트 연결 중…" : "에이전트를 쓸 수 없습니다"}
            onChange={event => { setDraft(event.target.value); recalled.current.at = prompts.length; }}
            onKeyDown={event => { recallOnArrow(event); sendOnEnter(() => void send())(event); }} />
          <button type="submit" className="chat-send" aria-label="보내기" disabled={!agent.agent || !draft.trim()}><ArrowUp size={16} /></button>
        </div>
      </form>
    </section>
  );
}
