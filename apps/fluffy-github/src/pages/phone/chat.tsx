import { Button, IconButton } from "@yoophi/app-kit-react";
import { useAutosize } from "@yoophi/workbench-agent-chat/ui";
import { ArrowLeft, ArrowUp, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PullRequest } from "../../entities/pull-request";
import { fromPhone } from "../../features/agent-chat";
import { ChatRows, PullMention } from "../review-requests/chat-rows";
import { api, type Chat, type Message } from "./api";

const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

/** The conversation in the window on the Mac. What the agent asks leave for is answered there. */
export function ChatPage({ pull, detach, back, openPull }: { pull?: PullRequest; detach: () => void; back: () => void; openPull: (url: string) => void }) {
  const [chat, setChat] = useState<Chat>();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const seen = useRef(0);
  const thread = useRef<HTMLDivElement>(null);
  /** Reading further up is not disturbed by what arrives. */
  const atEnd = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  useAutosize(input, draft);

  const load = useCallback(async () => {
    try {
      const answer = await api(`chat?seen=${seen.current}`);
      if (answer.status !== 204) {
        const next: Chat = await answer.json();
        seen.current = next.version;
        setChat(next);
      }
      setError("");
    } catch (error) {
      setError(reason(error));
    }
  }, []);

  const shown = chat?.shown;
  const waiting = chat?.waiting ?? [];
  const working = !!shown?.busy || waiting.some(({ failed }) => !failed);
  useEffect(() => {
    const look = () => { if (!document.hidden) void load(); };
    look();
    const timer = setInterval(look, working ? 2_000 : 5_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [load, working]);

  useEffect(() => { if (atEnd.current) thread.current?.scrollTo({ top: thread.current.scrollHeight }); }, [chat]);

  async function send(text: string, url?: string | null) {
    setSending(true);
    try {
      await api("chat", "POST", { text, url });
      atEnd.current = true;
      await load();
      return true;
    } catch (error) {
      setError(reason(error));
      return false;
    } finally {
      setSending(false);
    }
  }

  async function submit() {
    if (!sending && draft.trim() && await send(draft, pull?.url)) setDraft("");
  }

  const stop = () => void api("chat", "DELETE").then(load, error => setError(reason(error)));
  const unsent = (message: Message) => <div key={message.id} className="agent-message-user" data-pending={!message.failed || undefined}>
    {message.url && <PullMention mention={{ title: message.url.split("/").slice(4).join("/").replace("/pull/", "#") }} />}
    {message.text}
    {message.failed && <p className="phone-unsent">에이전트에게 보내지 못했습니다. <button type="button" disabled={sending} onClick={() => void send(message.text, message.url)}>다시 보내기</button></p>}
  </div>;

  return <>
    <header className="phone-head">
      <IconButton aria-label="뒤로" title="뒤로" onClick={back}><ArrowLeft size={18} /></IconButton>
      <h1>에이전트</h1>
      <span className="chat-state" role="status">{shown?.state}</span>
      {shown?.busy && <Button variant="outline" size="sm" onClick={stop}>중단</Button>}
    </header>
    <div className="agent-thread" ref={thread} role="log" aria-live="polite"
      onScroll={({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => { atEnd.current = scrollHeight - scrollTop - clientHeight < 60; }}>
      {!chat && !error && <p className="agent-thread-note">불러오는 중…</p>}
      {chat && !shown && <p className="agent-thread-note">Mac의 창이 아직 대화를 보내지 않았습니다.</p>}
      {shown && !shown.rows.length && !waiting.length && <p className="agent-thread-note">코드와 PR에 대해 물어보세요. 승인, 댓글, 머지는 GitHub 앱에서 직접 합니다.</p>}
      {shown && <ChatRows rows={shown.rows.map(row => row.role === "user" && row.text.startsWith(fromPhone) ? { ...row, text: row.text.slice(fromPhone.length) } : row)} openPull={openPull} />}
      {waiting.map(unsent)}
      {shown?.asking.map((title, index) => <div key={index} className="agent-permission"><p><b>Mac에서 확인이 필요합니다.</b> {title}</p></div>)}
      {shown?.busy && !shown.asking.length && <p className="agent-thread-note">응답 중…</p>}
    </div>
    {(error || shown?.error) && <p className="error" role="alert">{error || shown?.error}</p>}
    <form className="chat-input" onSubmit={event => { event.preventDefault(); void submit(); }}>
      {pull && <div className="chat-options"><span className="agent-mention"><span>{pull.repository.nameWithOwner.split("/")[1]}#{pull.number} {pull.title}</span>
        <button type="button" aria-label="대화에서 빼기" onClick={detach}><X size={14} /></button></span></div>}
      <div>
        {/* Enter starts a new line: a phone's keyboard has no Shift+Enter. */}
        <textarea ref={input} rows={1} maxLength={4000} value={draft} aria-label="에이전트에게 보낼 메시지" placeholder="코드나 PR에 대해 물어보세요" onChange={event => setDraft(event.target.value)} />
        <button type="submit" className="chat-send" aria-label="보내기" disabled={sending || !draft.trim()}><ArrowUp size={18} /></button>
      </div>
    </form>
  </>;
}
