import { approvedByMe, inGroup, status, type PullRequest } from "../../entities/pull-request/index.ts";

/** What the agent is asked to do with the pull requests that came in, after the list is read again. */
export const tasks = [
  { id: "sort", label: "분류하기", most: 50, prompt: "(자동) 새로 올라온 PR이야. 분류하고, 지금 볼 것만 이유와 함께 알려 줘.", needs: (pull: PullRequest) => inGroup(pull, "unsorted") },
  // Each one is read in full, so many at once would fill the conversation.
  { id: "write", label: "리뷰 문서 만들기", most: 5, prompt: "(자동) 새로 올라온 PR이야. 리뷰 문서를 만들어 줘.", needs: (pull: PullRequest) => status(pull) === "waiting" && !approvedByMe(pull) && !pull.document },
] as const;

export type Task = typeof tasks[number];

/** For each task that is on, the addresses it is done with: those listed when it was turned on, and those already asked about. */
export type Automatic = Partial<Record<Task["id"], string[]>>;

const key = "fluffy-github.automatic";
export const loadAutomatic = (): Automatic => JSON.parse(localStorage.getItem(key) ?? "{}");
export const saveAutomatic = (automatic: Automatic) => localStorage.setItem(key, JSON.stringify(automatic));

/** A task that was on keeps what it is done with. One turned on now leaves out what is already listed. */
export const turnOn = (automatic: Automatic, on: Task["id"][], pulls: PullRequest[]): Automatic =>
  Object.fromEntries(on.map(id => [id, automatic[id] ?? pulls.map(pull => pull.url)]));

/** The pull requests to ask about now, none while the task is off. The rest wait for the next time. */
export function due(task: Task, automatic: Automatic, pulls: PullRequest[]) {
  const done = automatic[task.id];
  return done ? pulls.filter(pull => task.needs(pull) && !done.includes(pull.url)).slice(0, task.most) : [];
}
