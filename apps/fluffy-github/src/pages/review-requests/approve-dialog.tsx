import { invoke } from "@tauri-apps/api/core";
import { Button } from "@yoophi/app-kit-react";
import { useEffect, useRef, useState } from "react";
import type { PullRequest } from "../../entities/pull-request";

/** Asks once more, then approves on GitHub one by one. Those that failed stay with the reason. */
export function ApproveDialog({ pulls, approved, close }: { pulls: PullRequest[]; approved: (pull: PullRequest) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [left, setLeft] = useState(pulls);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);

  useEffect(() => dialog.current?.showModal(), []);

  async function approve() {
    setRunning(true);
    setErrors({});
    let failed = false;
    for (const { url, headRefOid } of left) {
      try {
        approved(await invoke<PullRequest>("approve", { url, head: headRefOid }));
        setLeft(left => left.filter(pull => pull.url !== url));
      } catch (reason) {
        failed = true;
        setErrors(errors => ({ ...errors, [url]: String(reason) }));
      }
    }
    setRunning(false);
    if (!failed) close();
  }

  return (
    <dialog ref={dialog} className="approve" aria-labelledby="approve-title" onCancel={event => { if (running) event.preventDefault(); }} onClose={close}>
      <h2 id="approve-title">PR {left.length}건을 승인할까요?</h2>
      <p>GitHub에 내 이름으로 승인이 남습니다. 자동 병합이 켜진 PR은 바로 병합될 수 있습니다.</p>
      <ul>
        {left.map(pull => <li key={pull.url}>
          <b>{pull.title}</b>
          <span>{pull.repository.nameWithOwner} #{pull.number} · {pull.author.login} · <code>{pull.headRefOid.slice(0, 7)}</code></span>
          {errors[pull.url] && <p className="error" role="alert">{errors[pull.url]}</p>}
        </li>)}
      </ul>
      <div>
        <Button variant="outline" size="sm" disabled={running} onClick={close}>취소</Button>
        <Button size="sm" disabled={running} onClick={() => void approve()}>{running ? "승인하는 중…" : "승인"}</Button>
      </div>
    </dialog>
  );
}
