import { Button, IconButton } from "@yoophi/app-kit-react";
import { ArrowLeft, Bell, ExternalLink, FileText, MessageCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ago, approvedByMe, isStale, pullUrl, status, type PullRequest } from "../../entities/pull-request";
import { drawCharts } from "../review-requests/draw-charts";
import { LabelChip } from "../review-requests/labels";
import { StatusBadge } from "../review-requests/status-badge";
import { api, type Job, type Shown } from "./api";
import { ChatPage } from "./chat";
import { Notifications } from "./notifications";
import "../review-requests/review-requests.css";
import "./phone.css";

/** What the address names: a pull request, the chat, or the chat about a pull request. A notification opens one this way. */
function fromAddress() {
  const asked = new URLSearchParams(location.search);
  return { opened: pullUrl(asked.get("pull") ?? ""), chat: asked.has("chat") };
}
const address = (pull: string | null, chat = false) => `/?${[pull && `pull=${encodeURIComponent(pull)}`, chat && "chat"].filter(Boolean).join("&")}`;

const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

const progress: Record<Job["state"], string> = {
  waiting: "에이전트 차례를 기다리는 중…",
  asked: "에이전트가 문서를 쓰는 중…",
  done: "",
  unsaved: "에이전트가 문서를 저장하지 않았습니다. 이유는 Mac의 채팅에 있습니다.",
};

/** The list and the documents on the user's phone. Approving is GitHub's own app's. */
export function Phone() {
  const [shown, setShown] = useState<Shown>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [{ opened, chat }, setPage] = useState(fromAddress);
  const [notices, setNotices] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setShown(await (await api("state")).json());
      setError("");
    } catch (error) {
      setError(reason(error));
    } finally {
      setLoading(false);
    }
  }, []);

  const go = useCallback((pull: string | null, chat?: boolean) => {
    history.pushState(null, "", address(pull, chat));
    setPage(fromAddress());
  }, []);

  useEffect(() => {
    void load();
    const back = () => setPage(fromAddress());
    const seen = () => { if (!document.hidden) void load(); };
    // A tapped notification, while this is already open.
    const told = (event: MessageEvent<string>) => { go(event.data || null, !event.data); void load(); };
    window.addEventListener("popstate", back);
    document.addEventListener("visibilitychange", seen);
    navigator.serviceWorker?.addEventListener("message", told);
    return () => {
      window.removeEventListener("popstate", back);
      document.removeEventListener("visibilitychange", seen);
      navigator.serviceWorker?.removeEventListener("message", told);
    };
  }, [load, go]);

  const working = shown?.jobs.some(({ state }) => state === "waiting" || state === "asked");
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(); }, working ? 10_000 : 60_000);
    return () => clearInterval(timer);
  }, [load, working]);

  async function write(url: string) {
    try {
      await api("jobs", "POST", { url });
      await load();
    } catch (error) {
      setError(reason(error));
    }
  }

  const failure = error && <p className="error" role="alert">{error}</p>;
  if (chat) return <main className="phone">
    <ChatPage pull={shown?.pulls.find(pull => pull.url === opened)} back={() => go(opened)} openPull={url => go(url)}
      detach={() => { history.replaceState(null, "", address(null, true)); setPage(fromAddress()); }} />
  </main>;
  if (opened) return <main className="phone">
    <PullPage key={opened} url={opened} pull={shown?.pulls.find(pull => pull.url === opened)} job={shown?.jobs.find(job => job.url === opened)}
      write={() => void write(opened)} ask={shown?.chat ? () => go(opened, true) : undefined} back={() => go(null)} failure={failure} />
  </main>;

  return <main className="phone">
    <header className="phone-head">
      <h1>리뷰 요청 {shown && <span>{shown.pulls.filter(pull => pull.state === "OPEN").length}</span>}</h1>
      {shown?.chat && <IconButton aria-label="에이전트와 대화" title="에이전트와 대화" onClick={() => go(null, true)}><MessageCircle size={18} /></IconButton>}
      <IconButton aria-label="알림" title="알림" aria-expanded={notices} disabled={!shown} onClick={() => setNotices(!notices)}><Bell size={18} /></IconButton>
      <IconButton aria-label="다시 읽기" title="다시 읽기" disabled={loading} onClick={() => void load()}><RefreshCw size={18} className={loading ? "spin" : undefined} /></IconButton>
    </header>
    {notices && shown && <Notifications shown={shown} changed={load} />}
    {failure}
    {shown && <section className="list" aria-label="PR 목록"><ul className="list-rows">
      {shown.pulls.map(pull => <li key={pull.url} data-status={status(pull)} data-approved={approvedByMe(pull) || undefined}>
        <button type="button" onClick={() => go(pull.url)}>
          {pull.document && <span className="list-document" role="img" aria-label="문서 있음" />}
          <span className="list-times">{ago(pull.updatedAt)}</span>
          <span className="list-title">{pull.title}</span>
          <span className="list-meta">
            <StatusBadge pull={pull} />
            <span>{pull.repository.nameWithOwner.split("/")[1]}</span>
            <span className="list-number">#{pull.number}</span>
            <span className="list-author">{pull.author.login}</span>
          </span>
          {pull.labels && <span className="labels">{pull.labels.map(label => <LabelChip key={label.name} label={label} pull={pull} />)}</span>}
          {pull.sorted && <span className="list-note" data-group={pull.sorted.group}>{pull.sorted.note}</span>}
        </button>
      </li>)}
    </ul></section>}
    {!error && !shown?.pulls.length && <p className="list-empty">{shown ? "리뷰를 기다리는 PR이 없습니다." : "불러오는 중…"}</p>}
  </main>;
}

// Links leave the frame, and the text uses the width of a phone.
const fitted = (html: string) => html.replace("</head>", `<base target="_blank"><style>
@media (max-width: 640px) { body { padding: 20px 16px 48px; } h1 { font-size: 20px; } table { display: block; overflow-x: auto; } }
</style></head>`);

/** One pull request's document. `pull` is missing for one that left the list; its document stays readable. */
function PullPage({ url, pull, job, write, ask, back, failure }: { url: string; pull?: PullRequest; job?: Job; write: () => void; ask?: () => void; back: () => void; failure: React.ReactNode }) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const [, owner, repository, , number] = new URL(url).pathname.split("/");
  const working = job?.state === "waiting" || job?.state === "asked";

  useEffect(() => {
    let current = true;
    setError("");
    api(`document?url=${encodeURIComponent(url)}`).then(answer => answer.text()).then(drawCharts).then(
      found => { if (current) setHtml(fitted(found)); },
      // Without one there is a button instead.
      error => { if (current && pull?.document) setError(reason(error)); },
    );
    return () => { current = false; };
  }, [url, pull?.document]);

  return <>
    <header className="phone-head">
      <IconButton aria-label="목록으로" title="목록으로" onClick={back}><ArrowLeft size={18} /></IconButton>
      <p>{owner}/{repository} #{number}</p>
      <Button asChild size="sm"><a href={url} target="_blank" rel="noreferrer"><ExternalLink />GitHub에서 열기</a></Button>
    </header>
    {pull && <div className="phone-pull">
      <h1>{pull.title}</h1>
      <div className="list-meta"><StatusBadge pull={pull} /><span>{pull.author.login} · {ago(pull.updatedAt)}</span>
        <span className="phone-actions">
          {html && <Button variant="outline" size="sm" disabled={working} onClick={write}>다시 만들기</Button>}
          {ask && <Button variant="outline" size="sm" onClick={ask}>물어보기</Button>}
        </span></div>
    </div>}
    {failure}
    {error && <p className="error" role="alert">{error}</p>}
    {job && progress[job.state] && <p className="document-stale" role="status">{progress[job.state]}</p>}
    {html && pull && isStale(pull) && <p className="document-stale">문서를 만든 뒤 PR이 바뀌었습니다.</p>}
    {/* No script runs in it; its links open outside. */}
    {html ? <iframe title="문서" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={html} />
      : pull?.document ? !error && <p className="document-empty" role="status">문서를 불러오는 중…</p>
      : <div className="document-empty">
        <FileText size={28} aria-hidden="true" />
        <p>{pull ? "아직 문서가 없습니다. 에이전트가 PR을 읽고 한 장으로 정리합니다." : "목록에 없는 PR입니다."}</p>
        {pull && <Button disabled={working} onClick={write}>{working ? "만드는 중…" : "문서 만들기"}</Button>}
      </div>}
  </>;
}
