import { X } from "lucide-react";
import { useId, type FormEvent, type ReactNode } from "react";
import type { Label, PullRequest } from "../../entities/pull-request";

/** One the pull request got before its latest commit is dimmed: what it says may no longer hold. */
export function LabelChip({ label, pull, children }: { label: Label; pull: PullRequest; children?: ReactNode }) {
  const old = label.head !== pull.headRefOid;
  return <span className="pull-label" data-old={old || undefined} title={[label.note, old && "라벨을 단 뒤 새 커밋이 올라왔습니다."].filter(Boolean).join("\n") || undefined}>
    <span>{label.name}{old && " · 이전 커밋"}</span>{children}
  </span>;
}

/** The labels of the pull request being read. `names` are those in use, offered while typing. */
export function LabelEditor({ pull, names, setLabel }: { pull: PullRequest; names: string[]; setLabel: (name: string, on: boolean) => void }) {
  const list = useId();
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (name) setLabel(name, true);
    event.currentTarget.reset();
  }
  return <div className="labels">
    {pull.labels?.map(label => <LabelChip key={label.name} label={label} pull={pull}>
      <button type="button" aria-label={`${label.name} 라벨 떼기`} title="라벨 떼기" onClick={() => setLabel(label.name, false)}><X size={12} /></button>
    </LabelChip>)}
    <form onSubmit={add}>
      <input name="name" list={list} maxLength={40} aria-label="라벨 추가" placeholder="+ 라벨" autoComplete="off" title="이 앱에만 보이는 라벨입니다. 적고 Enter를 누르세요" />
      <datalist id={list}>{names.map(name => <option key={name} value={name} />)}</datalist>
    </form>
  </div>;
}
