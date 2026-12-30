import { invoke } from "@tauri-apps/api/core";
import { Button, Checkbox, Input } from "@yoophi/app-kit-react";
import { useEffect, useRef, useState } from "react";
import type { PullRequest } from "../../entities/pull-request";
import { loadAutomatic, saveAutomatic, tasks, turnOn } from "./automatic";

/** What the agent does on its own, and where `gh` is: an app started from Finder does not get the shell's PATH, so it may not find it.
 *  `pulls` is the list, once it was read. */
export function SettingsDialog({ pulls, saved, close }: { pulls?: PullRequest[]; saved: () => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [on, setOn] = useState(() => tasks.map(({ id }) => id).filter(id => loadAutomatic()[id]));
  const [path, setPath] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fail = (reason: unknown) => setError(String(reason));

  useEffect(() => {
    dialog.current?.showModal();
    invoke<{ chosen: string | null; found: string | null }>("gh_path").then(({ chosen, found }) => { setPath(chosen ?? ""); setFound(found); }, fail);
  }, []);

  async function save() {
    setSaving(true);
    try {
      await invoke("set_gh_path", { path });
      if (pulls) saveAutomatic(turnOn(loadAutomatic(), on, pulls));
      saved();
      close();
    } catch (reason) {
      fail(reason);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="settings-title" onClose={close}>
      <h2 id="settings-title">설정</h2>
      <form id="settings" onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={!pulls} aria-describedby="automatic-help">
          <legend>새로 올라온 PR을 에이전트에게 자동으로 맡기기</legend>
          {tasks.map(({ id, label }) => <label key={id}>
            <Checkbox checked={on.includes(id)} onChange={() => setOn(on.includes(id) ? on.filter(item => item !== id) : [...on, id])} />{label}
          </label>)}
          <p id="automatic-help">5분마다 목록을 새로 고친 뒤 채팅으로 요청합니다. 에이전트가 답하는 중이면 다음 차례에 보냅니다. 켤 때 이미 목록에 있는 PR은 빼고, 문서는 리뷰가 필요한 PR만 한 번에 5건까지 만듭니다. 에이전트 사용량이 듭니다.</p>
        </fieldset>
        <label htmlFor="gh-path">gh 경로</label>
        <span>
          <Input id="gh-path" aria-describedby="gh-help" spellCheck={false} autoCorrect="off" autoCapitalize="off" placeholder={found ?? "/opt/homebrew/bin/gh"} value={path}
            onChange={event => { setPath(event.target.value); setError(""); }} />
          <Button type="button" variant="outline" size="sm" onClick={() => void invoke<string | null>("pick_gh").then(picked => { if (picked) { setPath(picked); setError(""); } }, fail)}>찾아보기…</Button>
        </span>
      </form>
      <p id="gh-help">{found ? `비워 두면 자동으로 찾은 ${found}를 씁니다.` : "gh를 자동으로 찾지 못했습니다. 터미널에서 which gh로 나오는 경로를 적으세요."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div>
        <Button variant="outline" size="sm" onClick={close}>취소</Button>
        <Button type="submit" form="settings" size="sm" disabled={saving}>{saving ? "확인하는 중…" : "저장"}</Button>
      </div>
    </dialog>
  );
}
