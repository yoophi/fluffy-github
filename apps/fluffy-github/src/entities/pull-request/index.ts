export type Group = "now" | "later" | "skip";

export type Label = { name: string; note: string; head: string };

export type PullRequest = {
  number: number;
  title: string;
  url: string;
  isDraft: boolean;
  state: "OPEN" | "MERGED" | "CLOSED";
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  /** My own last review. */
  viewerLatestReview: { state: string } | null;
  /** I wrote a comment, on the whole or on a line, or a review with text. */
  viewerCommented: boolean;
  createdAt: string;
  updatedAt: string;
  /** Its latest commit when it was read; an approval is for this one only. */
  headRefOid: string;
  author: { login: string };
  repository: { nameWithOwner: string };
  sorted?: { group: Group; note: string };
  /** Marks that only this app shows, each with the commit it was given for. */
  labels?: Label[];
  /** When its document was written, in milliseconds since 1970. */
  document?: number;
};

export type Status = "waiting" | "approved" | "changes" | "draft" | "merged" | "closed";

export const statuses: { id: Status; label: string }[] = [
  { id: "waiting", label: "Review required" },
  { id: "approved", label: "Approved" },
  { id: "changes", label: "Changes requested" },
  { id: "draft", label: "Draft" },
  { id: "merged", label: "Merged" },
  { id: "closed", label: "Closed" },
];

export function status(pull: PullRequest): Status {
  if (pull.state !== "OPEN") return pull.state === "MERGED" ? "merged" : "closed";
  if (pull.isDraft) return "draft";
  if (pull.reviewDecision === "APPROVED") return "approved";
  return pull.reviewDecision === "CHANGES_REQUESTED" ? "changes" : "waiting";
}

export const approvedByMe = (pull: PullRequest) => pull.viewerLatestReview?.state === "APPROVED";
/** Who approves it now, by each one's last decision: a later comment leaves an approval standing. `reviews` are in GitHub's order, oldest first. */
export function approvers(reviews: { author: string; state: string }[]) {
  const decided = new Map(reviews.filter(({ state }) => ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(state)).map(({ author, state }) => [author, state]));
  return [...decided].filter(([, state]) => state === "APPROVED").map(([author]) => author);
}
export const canApprove = (pull: PullRequest) => pull.state === "OPEN" && !approvedByMe(pull);

export type Filter = "all" | "unsorted" | Group;

export const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "unsorted", label: "미분류" },
  { id: "now", label: "지금" },
  { id: "later", label: "나중에" },
  { id: "skip", label: "건너뛰기" },
];

/** A finished pull request without a group no longer needs one, so it is not "unsorted". */
export const inGroup = (pull: PullRequest, filter: Filter) =>
  filter === "all" || (filter === "unsorted" ? !pull.sorted && pull.state === "OPEN" : pull.sorted?.group === filter);

export type Period = "all" | "day" | "week" | "month" | "range";

export const periods: { id: Period; label: string; days?: number }[] = [
  { id: "all", label: "전체 기간" },
  { id: "day", label: "최근 1일", days: 1 },
  { id: "week", label: "최근 1주", days: 7 },
  { id: "month", label: "최근 1개월", days: 30 },
  { id: "range", label: "날짜 선택" },
];

/** By its last change. `from` and `to` are local days such as "2026-12-24", both included; an empty one is no limit. */
export function inPeriod(pull: PullRequest, period: Period, from: string, to: string, now = Date.now()) {
  const at = Date.parse(pull.updatedAt);
  if (period === "range") return (!from || at >= Date.parse(`${from}T00:00`)) && (!to || at <= Date.parse(`${to}T23:59:59.999`));
  const days = periods.find(item => item.id === period)?.days;
  return !days || at >= now - days * 24 * 60 * 60_000;
}

/** Every word must appear in the title, repository, author, number, labels or note. */
export function matches(pull: PullRequest, query: string) {
  const text = `${pull.title} ${pull.repository.nameWithOwner} ${pull.author.login} #${pull.number} ${pull.labels?.map(label => label.name).join(" ") ?? ""} ${pull.sorted?.note ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word));
}

export const isStale = (pull: PullRequest) => pull.document !== undefined && Date.parse(pull.updatedAt) > pull.document;

export function ago(time: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(time)) / 60_000));
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  return `${Math.floor(minutes / (24 * 60))}일 전`;
}

/** The local date and time, such as "12/24 15:56", with the year when it is not this one. */
export function clock(time: string, now = Date.now()) {
  const date = new Date(time);
  const two = (value: number) => String(value).padStart(2, "0");
  const year = date.getFullYear() === new Date(now).getFullYear() ? "" : `${two(date.getFullYear() % 100)}/`;
  return `${year}${date.getMonth() + 1}/${date.getDate()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export type Grouping = "none" | "repository" | "time" | "author";

export const groupings: { id: Grouping; label: string }[] = [
  { id: "none", label: "묶지 않음" },
  { id: "repository", label: "저장소별" },
  { id: "time", label: "시간대별" },
  { id: "author", label: "요청자별" },
];

/** By calendar day in local time, so "오늘" starts at midnight. */
function period(time: string, now: number) {
  const midnight = new Date(now);
  const daysAgo = (days: number) => new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - days).getTime();
  const at = Date.parse(time);
  if (at >= daysAgo(0)) return "오늘";
  if (at >= daysAgo(1)) return "어제";
  if (at >= daysAgo(7)) return "지난 7일";
  if (at >= daysAgo(30)) return "지난 30일";
  return "더 오래전";
}

/** Sections in the order their first pull request appears, so the latest activity comes first. */
export function sections(pulls: PullRequest[], grouping: Exclude<Grouping, "none">, now = Date.now()) {
  const found = new Map<string, PullRequest[]>();
  for (const pull of pulls) {
    const name = grouping === "repository" ? pull.repository.nameWithOwner
      : grouping === "author" ? pull.author.login
      : period(pull.updatedAt, now);
    found.set(name, [...(found.get(name) ?? []), pull]);
  }
  return [...found].map(([name, pulls]) => ({ name, pulls }));
}

/** The address of the pull request a link points into (its files, a comment), or null for any other link. */
export function pullUrl(link: string) {
  return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+(?![\w.-])/.exec(link)?.[0] ?? null;
}
