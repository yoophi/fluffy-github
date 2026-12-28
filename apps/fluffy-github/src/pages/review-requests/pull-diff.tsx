import { Button, Disclosure } from "@yoophi/app-kit-react";
import { ChevronsDownUp, ChevronsUpDown, PanelLeft } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { diffLines, fileTree, type FileDiff, type FileTree } from "../../entities/pull-request/diff";

const statusLabel: Partial<Record<FileDiff["status"], string>> = { added: "추가", removed: "삭제", renamed: "이름 바꿈", copied: "복사" };

/** Lines shown at first. Longer files, such as lock files, start closed. */
const perFile = 400;
const inTotal = 3000;

const treeKey = "fluffy-github.diff-tree";

function openAtFirst(files: FileDiff[]) {
  let left = inTotal;
  return new Set(files.filter(file => {
    const length = file.additions + file.deletions;
    return length <= perFile && (left -= length) >= 0;
  }).map(file => file.path));
}

export const PullDiff = memo(function PullDiff({ files }: { files: FileDiff[] }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => openAtFirst(files));
  const [showsTree, setShowsTree] = useState(localStorage.getItem(treeKey) !== "off");
  const tree = useMemo(() => fileTree(files.map(file => file.path)), [files]);
  const list = useRef<HTMLDivElement>(null);

  const setOpen = useCallback((path: string, open: boolean) => setOpened(opened => {
    if (opened.has(path) === open) return opened;
    const next = new Set(opened);
    if (open) next.add(path); else next.delete(path);
    return next;
  }), []);

  function toggleTree() {
    setShowsTree(!showsTree);
    localStorage.setItem(treeKey, showsTree ? "off" : "on");
  }

  function show(file: number) {
    // Opened first: a closed file at the end could not be scrolled to the top.
    flushSync(() => setOpen(files[file].path, true));
    list.current?.children[file].scrollIntoView();
  }

  if (!files.length) return <p className="list-empty">바뀐 파일이 없습니다.</p>;
  return (
    <div className="diff">
      <div className="diff-bar">
        <Button variant="ghost" size="sm" aria-expanded={showsTree} onClick={toggleTree}><PanelLeft />파일 트리 {showsTree ? "숨기기" : "보이기"}</Button>
        <Button variant="ghost" size="sm" disabled={!opened.size} onClick={() => setOpened(new Set())}><ChevronsDownUp />모두 접기</Button>
        <Button variant="ghost" size="sm" disabled={opened.size === files.length} onClick={() => setOpened(new Set(files.map(file => file.path)))}><ChevronsUpDown />모두 펴기</Button>
      </div>
      <div className="diff-body">
        {showsTree && <nav className="diff-tree" aria-label="바뀐 파일"><Tree nodes={tree} show={show} /></nav>}
        <div className="details" ref={list}>
          {files.map(file => <File key={file.path} file={file} open={opened.has(file.path)} setOpen={setOpen} />)}
        </div>
      </div>
    </div>
  );
});

function Tree({ nodes, show }: { nodes: FileTree[]; show: (file: number) => void }) {
  return <ul>
    {nodes.map(({ name, file, children }) => <li key={file ?? `${name}/`}>
      {file === undefined
        ? <details open><summary title={name}>{name}</summary><Tree nodes={children} show={show} /></details>
        : <button type="button" title={name} onClick={() => show(file)}>{name}</button>}
    </li>)}
  </ul>;
}

const File = memo(function File({ file, open, setOpen }: { file: FileDiff; open: boolean; setOpen: (path: string, open: boolean) => void }) {
  const lines = useMemo(() => open && file.patch ? diffLines(file.patch) : [], [open, file.patch]);
  return (
    <Disclosure open={open} onToggle={event => setOpen(file.path, event.currentTarget.open)}>
      <summary>
        <code>{file.from && `${file.from} → `}{file.path}</code>
        {statusLabel[file.status] && <span className="badge">{statusLabel[file.status]}</span>}
        <span><ins>+{file.additions}</ins> <del>−{file.deletions}</del></span>
      </summary>
      {open && (file.patch
        ? <div className="diff-lines" style={{ containIntrinsicHeight: `auto ${lines.length * 1.55}em` }}><div>{lines.map((line, index) => <div key={index} data-kind={line.kind}>
          <span>{line.old}</span><span>{line.new}</span><code>{line.text}</code>
        </div>)}</div></div>
        : <p className="chat-note">{file.additions + file.deletions ? "너무 커서 GitHub이 내용을 주지 않습니다." : "글자로 보여 줄 변경이 없습니다."}</p>)}
    </Disclosure>
  );
});
