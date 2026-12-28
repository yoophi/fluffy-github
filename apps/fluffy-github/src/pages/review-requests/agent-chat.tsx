import { Button, IconButton, Select } from "@yoophi/app-kit-react";
import { readMessage, threadRows, type Agent, type Mention } from "@yoophi/workbench-agent-chat";
import { ArrowUp, GitPullRequest, SquarePen, Wrench, X } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { notePattern } from "../../features/agent-chat";
import { separateDirectives } from "../../features/agent-chat/directives";
import { toolCalls, type ToolCall } from "../../features/agent-chat/tools";
import { Markdown } from "./markdown";

function UserMessage({ sent, pending }: { sent: string; pending?: boolean }) {
  const { text, mentions } = readMessage(sent, notePattern);
  return (
    <div className="chat-user" data-pending={pending || undefined}>
      {mentions.map(mention => <span className="chat-mention" key={mention.id}><GitPullRequest size={12} aria-hidden="true" /><span>{mention.title}</span></span>)}
      {text}
    </div>
  );
}

const callLabel: Record<string, string> = { pending: "대기", in_progress: "진행 중", completed: "완료", failed: "실패" };

/** What the agent called for one message. A call opens when it has a result to show. */
function ToolCalls({ calls }: { calls: ToolCall[] }) {
  return <ul className="chat-tools" aria-label="도구 호출">
    {calls.map(call => {
      const head = <><span title={call.title}>{call.title || "도구"}</span><small data-status={call.status}>{callLabel[call.status] ?? call.status}</small></>;
      return <li key={call.key}>{call.output ? <details><summary>{head}</summary><pre>{call.output}</pre></details> : <p>{head}</p>}</li>;
    })}
  </ul>;
}

const toolsKey = "fluffy-github.tools";

const stateLabel = {
  creating: "세션 여는 중", ready: "입력 대기", busy: "응답 중", closing: "세션 닫는 중",
  uncertain: "연결 확인 필요", failed: "세션 오류", closed: "종료됨", lost: "연결 끊김",
};

/** `attached` are the pull requests the next message is about. */
export function AgentChat({ agent, attached, detach, restart, openPull }: {
  agent: Agent; attached: Mention[]; detach: () => void; restart: () => void; openPull: (url: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [showTools, setShowTools] = useState(() => localStorage.getItem(toolsKey) === "on");
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { session } = agent;
  const rows = useMemo(() => threadRows(session?.events ?? []), [session?.events]);
  const calls = useMemo(() => showTools ? toolCalls(session?.events ?? []) : undefined, [showTools, session?.events]);
  const state = agent.connection === "reconnecting" ? "서버 재연결 중"
    : agent.connection === "disconnected" ? "서버 연결 끊김"
    : agent.loading ? "연결 중"
    : session ? stateLabel[session.status]
    : agent.agent ? "대화 준비" : "에이전트 없음";

  // The webview has no `field-sizing: content`, so the box grows with its text here, up to the CSS max-height.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [draft]);

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [rows, calls, agent.queue.length, agent.asking.length]);

  async function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    if (!(await agent.submit(text, attached))) setDraft(current => current || text);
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
        <span className="chat-state" role="status">{state}</span>
        <IconButton aria-label="새 대화" title="새 대화" onClick={restart}><SquarePen size={16} /></IconButton>
      </header>
      <div className="chat-thread" ref={thread} role="log" aria-live="polite">
        {!session && !agent.queue.length && <p className="chat-note">분류, 문서, 리뷰 초안을 맡기거나 바로 물어보세요. 승인과 댓글은 확인을 받은 뒤에만 올립니다.</p>}
        {agent.mcpUnavailable && <p className="chat-note">이 에이전트는 앱의 목록과 문서를 고칠 수 없습니다. 다른 에이전트를 고르세요.</p>}
        {rows.map(row => row.role === "user"
          ? <Fragment key={row.key}>
            <UserMessage sent={row.text} />
            {!!calls?.get(row.key)?.length && <ToolCalls calls={calls.get(row.key)!} />}
          </Fragment>
          : <Markdown key={row.key} text={separateDirectives(row.text)} openPull={openPull} />)}
        {agent.queue.map((sent, index) => <UserMessage key={index} sent={sent} pending />)}
        {agent.asking.map(permission => (
          <div key={permission.id} className="chat-permission" role="group" aria-label={permission.title}>
            <p>{permission.title}</p>
            <div>{permission.options.map(option => (
              <Button key={option.optionId} variant="outline" size="sm" disabled={permission.responding}
                onClick={() => agent.respondPermission(permission.id, option.optionId)}>{option.name}</Button>
            ))}</div>
          </div>
        ))}
        {session?.status === "busy" && !agent.asking.length && <p className="chat-note">응답 중…</p>}
      </div>
      {agent.error && <p className="error" role="alert">{agent.error}</p>}
      <form className="chat-input" onSubmit={event => { event.preventDefault(); void send(); }}>
        <div className="chat-options">
          {attached.length > 0 && <span className="chat-mention" title={attached.map(item => item.title).join("\n")}>
            <GitPullRequest size={12} aria-hidden="true" /><span>{attached.length > 1 ? `PR ${attached.length}건` : attached[0].title}</span>
            <button type="button" aria-label="대화에서 빼기" title="대화에서 빼기" onClick={() => { detach(); input.current?.focus(); }}><X size={12} /></button>
          </span>}
          <button type="button" className="chat-toggle" aria-pressed={showTools} title="에이전트가 쓴 도구와 결과를 대화에 표시합니다"
            onClick={() => { setShowTools(!showTools); localStorage.setItem(toolsKey, showTools ? "off" : "on"); }}><Wrench size={12} aria-hidden="true" />도구 호출</button>
        </div>
        <div>
          <textarea ref={input} rows={1} value={draft} aria-label="에이전트에게 보낼 메시지" disabled={!agent.agent}
            placeholder={agent.agent ? "PR에 대해 물어보세요" : agent.loading ? "에이전트 연결 중…" : "에이전트를 쓸 수 없습니다"}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              // Enter also confirms a Korean IME composition; that Enter must not send.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault();
              void send();
            }} />
          <button type="submit" className="chat-send" aria-label="보내기" disabled={!agent.agent || !draft.trim()}><ArrowUp size={16} /></button>
        </div>
      </form>
    </section>
  );
}
