import { invoke } from "@tauri-apps/api/core";
import { Button, IconButton } from "@yoophi/app-kit-react";
import { Check, ExternalLink, FileText, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ago, approvedByMe, approvers, isStale, type PullRequest } from "../../entities/pull-request";
import type { FileDiff } from "../../entities/pull-request/diff";
import { drawCharts } from "./draw-charts";
import { LabelEditor } from "./labels";
import { PullDetails, type Details } from "./pull-details";
import { PullDiff } from "./pull-diff";
import { StatusBadge } from "./status-badge";
import type { View } from "./tabs";

/** A pull request's details and changes from GitHub, and the document the agent wrote about it. */
export function PullView({ pull, details, loading, error: failure, refresh, approve, view, setView, write, labels, setLabel, openPull, nav }: {
  pull: PullRequest; details?: Details; loading: boolean; error: string; refresh: () => void; approve: () => void;
  view: View; setView: (view: View) => void; write?: () => void; labels: string[]; setLabel?: (name: string, on: boolean) => void; openPull: (url: string, newTab: boolean) => void; nav: ReactNode;
}) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const [diff, setDiff] = useState<{ of: string; files?: FileDiff[]; error?: string }>();
  const { url, document: written } = pull;
  const approving = approvers(details?.reviews ?? []);
  const commit = `${url}@${pull.headRefOid}`;
  const changes = diff?.of === commit ? diff : undefined;

  const readDiff = () => {
    setDiff({ of: commit });
    const set = (read: { files?: FileDiff[]; error?: string }) => setDiff(diff => diff?.of === commit ? { of: commit, ...read } : diff);
    invoke<FileDiff[]>("read_diff", { url }).then(files => set({ files }), reason => set({ error: String(reason) }));
  };
  useEffect(() => { if (view === "diff" && !changes) readDiff(); }, [view, commit]);

  useEffect(() => {
    let current = true;
    setHtml("");
    setError("");
    if (written) invoke<string>("read_document", { url }).then(drawCharts).then(found => { if (current) setHtml(found); }, reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [url, written]);

  return (
    <section className="document" aria-label="PR">
      <header className="document-head">
        <div className="head-line">
          {nav}
          <p>{pull.repository.nameWithOwner} #{pull.number} · {pull.author.login} · {ago(pull.updatedAt)}</p>
          <div className="head-actions">
            <IconButton aria-label={loading ? "상세를 읽는 중" : "상세 갱신"} title="상세 갱신" disabled={loading} onClick={refresh}><RefreshCw size={16} className={loading ? "spin" : undefined} /></IconButton>
            <a className="ak-icon-button" href={url} aria-label="GitHub에서 열기" title="GitHub에서 열기"><ExternalLink size={16} /></a>
            {pull.state === "OPEN" && <Button size="sm" disabled={loading || approvedByMe(pull)} onClick={approve}><Check />{approvedByMe(pull) ? "승인함" : "승인"}</Button>}
          </div>
        </div>
        <h2>{pull.title}</h2>
        <div className="head-facts">
          <StatusBadge pull={pull} />
          {approving.length > 0 && <p className="approvers"><Check size={13} aria-hidden="true" />승인 {approving.length}명: {approving.join(", ")}</p>}
          {setLabel && <LabelEditor pull={pull} names={labels} setLabel={setLabel} />}
        </div>
        <div className="head-line">
          <div className="tabs" role="group" aria-label="보기">
            <button type="button" aria-pressed={view === "details"} onClick={() => setView("details")}>상세</button>
            <button type="button" aria-pressed={view === "diff"} onClick={() => setView("diff")}>변경{details && ` ${details.changedFiles}`}</button>
            <button type="button" aria-pressed={view === "document"} onClick={() => setView("document")}>문서{written && <FileText size={13} role="img" aria-label="있음" />}</button>
          </div>
          {view === "document" && written && <div className="head-actions">
            <Button variant="outline" size="sm" disabled={!html} title="브라우저의 인쇄 메뉴에서 PDF로 저장할 수 있습니다"
              onClick={() => void invoke("open_document", { url, html }).catch(reason => setError(String(reason)))}>브라우저로 열기·PDF</Button>
            <Button variant="outline" size="sm" disabled={!write} onClick={write}>다시 만들기</Button>
          </div>}
        </div>
      </header>
      {view === "details" ? <>
        {failure && <p className="error" role="alert">{failure}</p>}
        {details ? <PullDetails key={url} details={details} repository={pull.repository.nameWithOwner} openPull={openPull} />
          : !failure && <p className="list-empty" role="status">상세정보를 불러오는 중…</p>}
      </> : view === "diff" ? <>
        {changes?.error && <p className="error" role="alert">{changes.error} <button type="button" onClick={readDiff}>다시 읽기</button></p>}
        {changes?.files ? <PullDiff key={commit} files={changes.files} /> : !changes?.error && <p className="list-empty" role="status">바뀐 파일을 불러오는 중…</p>}
      </> : <>
      {isStale(pull) && <p className="document-stale">문서를 만든 뒤 PR이 바뀌었습니다.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {/* The sandbox runs no script; a link in the document opens in the browser. */}
      {html ? <iframe title={`${pull.title} 문서`} sandbox="" srcDoc={html} />
        : !written && <div className="document-empty">
          <FileText size={28} aria-hidden="true" />
          <p>에이전트가 PR을 읽고 바뀐 내용, 먼저 볼 곳, 확인할 점을 한 장으로 정리합니다.</p>
          <Button disabled={!write} title={write ? undefined : "에이전트가 연결되고 목록에 있는 PR일 때 만들 수 있습니다"} onClick={write}>문서 만들기</Button>
        </div>}
      </>}
    </section>
  );
}
