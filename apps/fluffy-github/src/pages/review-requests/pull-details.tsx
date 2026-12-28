import { Disclosure } from "@yoophi/app-kit-react";
import { memo } from "react";
import { ago } from "../../entities/pull-request";
import type { Images } from "../../entities/pull-request/images";
import { Markdown } from "./markdown";

export type Details = {
  branch: string;
  labels: string[];
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: string;
  checks: { name: string; result: string }[];
  body: string;
  images: Images;
  reviews: { author: string; at: string | null; state: string; body: string }[];
  comments: { author: string; at: string; body: string }[];
};

const reviewLabel: Record<string, string> = { APPROVED: "승인", CHANGES_REQUESTED: "변경 요청", COMMENTED: "의견", DISMISSED: "취소됨", PENDING: "작성 중" };
const passed = ["SUCCESS", "NEUTRAL", "SKIPPED"];
const failed = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE"];

/** Memoized: every tab stays rendered to keep its scroll position, while the page renders with each piece of an answer. */
export const PullDetails = memo(function PullDetails({ details, repository, openPull }: {
  details: Details; repository: string; openPull: (url: string, newTab: boolean) => void;
}) {
  const failures = details.checks.filter(check => failed.includes(check.result));
  const running = details.checks.filter(check => !failed.includes(check.result) && !passed.includes(check.result));
  // A review without a text only counts when it decided something.
  const talk = [...details.reviews.filter(review => review.body || review.state !== "COMMENTED"), ...details.comments.map(comment => ({ ...comment, state: "" }))]
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));

  return (
    <div className="details">
      <p className="details-facts">
        <code>{details.branch}</code>
        <span>파일 {details.changedFiles}개 <ins>+{details.additions}</ins> <del>−{details.deletions}</del></span>
        {details.mergeable === "CONFLICTING" && <span className="badge" data-status="changes">충돌 있음</span>}
        {details.labels.map(label => <span className="badge" key={label}>{label}</span>)}
      </p>

      {details.body.trim() ? <Markdown text={details.body} repository={repository} images={details.images} openPull={openPull} /> : <p className="chat-note">본문이 없습니다.</p>}

      <h3>검사 {details.checks.length}</h3>
      {details.checks.length > 0 && <>
        <p>통과 {details.checks.length - failures.length - running.length} · 실패 {failures.length} · 진행 중 {running.length}</p>
        {failures.length + running.length > 0 && <ul className="details-list">
          {[...failures, ...running].map((check, index) => <li key={index}><span>{check.name}</span>
            <span className="badge" data-status={index < failures.length ? "changes" : "waiting"}>{index < failures.length ? "실패" : "진행 중"}</span></li>)}
        </ul>}
      </>}

      <h3>리뷰와 댓글 {talk.length}</h3>
      {talk.map((item, index) => {
        const head = <><b>{item.author}</b>{item.state && ` · ${reviewLabel[item.state] ?? item.state}`}{item.at && ` · ${ago(item.at)}`}</>;
        return item.body
          // Bots write long reports; those start closed.
          ? <Disclosure key={index} open={item.body.length < 800}><summary>{head}</summary><Markdown text={item.body} repository={repository} images={details.images} openPull={openPull} /></Disclosure>
          : <p key={index} className="details-review">{head}</p>;
      })}
    </div>
  );
});
