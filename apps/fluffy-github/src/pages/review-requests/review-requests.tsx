import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Menu } from "@tauri-apps/api/menu";
import { Button, Checkbox, DocumentBar, IconButton, Input, Select, Toolbar } from "@yoophi/app-kit-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@yoophi/app-kit-react/panels";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, Columns3, List, RefreshCw, Settings, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { ago, approvedByMe, canApprove, clock, filters, groupings, inGroup, inPeriod, matches, periods, sections, status, statuses, type Filter, type Grouping, type Period, type PullRequest, type Status } from "../../entities/pull-request";
import { bodyImages } from "../../entities/pull-request/images";
import { agentState } from "@yoophi/workbench-agent-chat";
import { chatRows, fromPhone, phoneSetup, useReviewAgent } from "../../features/agent-chat";
import { AgentChat } from "./agent-chat";
import { ApproveDialog } from "./approve-dialog";
import { due, loadAutomatic, saveAutomatic, tasks } from "./automatic";
import { CardDialog } from "./card-dialog";
import { LabelChip } from "./labels";
import type { Details } from "./pull-details";
import { PullView } from "./pull-view";
import { SettingsDialog } from "./settings-dialog";
import { StatusBadge, StatusLabel } from "./status-badge";
import { activeTab, closeOthers, closeTab, follow, move, moveTab, noTabs, openTab, readdress, setView, shownIn, type Tab } from "./tabs";
import "./review-requests.css";

const mention = (pull: PullRequest) => ({ kind: "pr", id: pull.url, title: `${pull.repository.nameWithOwner}#${pull.number} ${pull.title}` });

type Read = { pull?: PullRequest; details?: Details; loading: boolean; error: string };

const groupingKey = "fluffy-github.grouping";

const boardKey = "fluffy-github.board";

const refreshEvery = 5 * 60_000;

/** The agent looks idle for a moment between two messages. */
const idleFor = 5_000;

/** How often the phone is shown the conversation while it goes on. */
const showEvery = 1_000;

const widthKey = (panel: "list" | "chat") => `fluffy-github.${panel}-width`;
const savedWidth = (panel: "list" | "chat", otherwise: number) => `${Number(localStorage.getItem(widthKey(panel))) || otherwise}px`;
type PanelRef = Extract<ComponentProps<typeof ResizablePanel>["panelRef"], { current: unknown }>["current"];

/** The set with the item added, or removed if it was there. */
function toggled(set: ReadonlySet<string>, item: string) {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}

export function ReviewRequests() {
  const [pulls, setPulls] = useState<PullRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [wanted, setWanted] = useState<Status | "">("");
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [refreshed, setRefreshed] = useState("");
  const [grouping, setGrouping] = useState(() => groupings.find(item => item.id === localStorage.getItem(groupingKey))?.id ?? "none");
  /** The pull requests as cards by state, with the details in a dialog, instead of the list beside the details. */
  const [board, setBoard] = useState(() => localStorage.getItem(boardKey) === "true");
  const [widths] = useState(() => ({ list: savedWidth("list", 400), chat: savedWidth("chat", 380) }));
  const listPanel = useRef<PanelRef>(null);
  const chatPanel = useRef<PanelRef>(null);
  const draggedTab = useRef(0);
  /** Names of the closed sections. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [tabs, setTabs] = useState(noTabs);
  /** The one opened on the board. The tabs of the list wait until the user is back there. */
  const [card, setCard] = useState(noTabs);
  const setOpened = board ? setCard : setTabs;
  /** The lane as it was when its card was opened: approving or a refresh may move cards to another one. */
  const [lane, setLane] = useState<string[]>([]);
  /** What was last read about the opened pull requests, which need not be in the list. */
  const [reads, setReads] = useState<Record<string, Read>>({});
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  /** Shows the checked ones whatever the filters say. */
  const [onlyChecked, setOnlyChecked] = useState(false);
  /** Those the user is asked about before they are approved. */
  const [approving, setApproving] = useState<PullRequest[]>([]);
  /** The attached ones the user took out of the next message, as `attachedKey`. Other ones are attached again. */
  const [detached, setDetached] = useState("");
  const [settings, setSettings] = useState(false);
  const [conversation, setConversation] = useState(0);
  const agent = useReviewAgent(conversation);
  const latest = useRef(agent);
  latest.current = agent;
  /** Counts what the phone asked for, to look at it again. */
  const [asked, setAsked] = useState(0);
  const look = () => setAsked(asked => asked + 1);
  const handing = useRef(false);
  const idleSince = useRef(0);
  const shownChat = useRef({ at: 0, text: "" });

  async function refresh() {
    setLoading(true);
    try {
      // Merged, closed and reviewed ones stay in the list for a day.
      const since = `${new Date(Date.now() - 24 * 60 * 60_000).toISOString().slice(0, 19)}Z`;
      setPulls(await invoke<PullRequest[]>("refresh", { since }));
      setRefreshed(new Date().toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" }));
      setError("");
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // The agent sorted something or wrote a document.
    const stops = [
      listen<PullRequest[]>("rows", event => setPulls(event.payload)),
      // The agent picked some. A filter must not hide what it picked.
      listen<string[]>("select", event => { setChecked(new Set(event.payload)); setOnlyChecked(true); }),
      listen("remote-job", look),
      listen("remote-stop", () => latest.current.stop()),
    ];
    return () => stops.forEach(stop => void stop.then(off => off()));
  }, []);

  // The panels remember a layout for each view, but the chat is the same one in both.
  // They are put in place after the effects, so the width is set in the next frame.
  useEffect(() => {
    const frame = requestAnimationFrame(() => chatPanel.current?.resize(savedWidth("chat", 380)));
    return () => cancelAnimationFrame(frame);
  }, [board]);

  // Counted from the end of the last refresh, whoever started it, so that two never run at once.
  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => void refresh(), refreshEvery);
    return () => clearTimeout(timer);
  }, [loading]);

  // After each refresh, asks the agent about what came in. A busy agent is asked after the next one.
  const ready = !!agent.agent;
  const idle = ready && !agent.queue.length && !["creating", "busy", "closing"].includes(agent.session?.status ?? "")
    && !["reconnecting", "disconnected"].includes(agent.connection ?? "");
  useEffect(() => {
    if (loading || !idle) return;
    void (async () => {
      for (const task of tasks) {
        const automatic = loadAutomatic();
        const found = due(task, automatic, pulls);
        if (!found.length) continue;
        // Before it is sent, and kept if the agent fails later: asking again every time would spend the user's plan.
        saveAutomatic({ ...automatic, [task.id]: [...automatic[task.id] ?? [], ...found.map(pull => pull.url)] });
        if (!(await agent.submit(task.prompt, found.map(mention)))) return saveAutomatic(automatic);
      }
    })();
  }, [loading, ready]);

  useEffect(() => { if (idle) idleSince.current = Date.now(); }, [idle]);

  // Hands the agent the documents the phone asked for, or its next message. Those of the last time are over by then, written or not.
  useEffect(() => {
    if (loading || !idle) return;
    const timer = setTimeout(async () => {
      if (handing.current) return void setTimeout(look, showEvery);
      handing.current = true;
      // One at a time: the next one waits for the session this one may start.
      const submit = async (text: string, about: PullRequest[]) => latest.current.submit(fromPhone + text, about.map(mention), await phoneSetup());
      try {
        await invoke("end_remote_jobs", { asked: true });
        const about = await invoke<PullRequest[]>("take_remote_jobs");
        if (about.length) {
          if (!(await submit("이 PR을 읽고 문서로 만들어 줘.", about))) await invoke("end_remote_jobs", { asked: false });
          return;
        }
        const next = await invoke<[{ id: number; text: string }, PullRequest | null] | null>("next_remote_message");
        if (!next) return;
        const [{ id, text }, pull] = next;
        const sent = await submit(text, pull ? [pull] : []);
        await invoke("end_remote_message", { id, sent });
        if (!sent) look();
      } catch (reason) {
        setError(String(reason));
      } finally {
        handing.current = false;
      }
    }, Math.max(0, idleSince.current + idleFor - Date.now()));
    return () => clearTimeout(timer);
  }, [loading, idle, asked]);

  // Shows the phone the conversation. After every render, as an answer arrives in pieces.
  useEffect(() => {
    const timer = setTimeout(() => {
      const chat = {
        rows: chatRows(agent).slice(-50), asking: agent.asking.map(({ title }) => title),
        busy: !idle && ready, state: agentState(agent), error: agent.error,
      };
      const text = JSON.stringify(chat);
      if (text === shownChat.current.text) return;
      shownChat.current = { at: Date.now(), text };
      void invoke("show_chat", { chat });
    }, Math.max(0, shownChat.current.at + showEvery - Date.now()));
    return () => clearTimeout(timer);
  });

  const searched = pulls.filter(pull => matches(pull, query) && inPeriod(pull, period, from, to));
  const found = searched.filter(pull => !wanted || status(pull) === wanted);
  const picked = pulls.filter(pull => checked.has(pull.url));
  const shown = onlyChecked && picked.length ? picked : found.filter(pull => inGroup(pull, filter));
  const groups = grouping === "none" ? null : sections(shown, grouping);
  // One the filter leaves out has no lane; the checked ones are shown whatever it says.
  const lanes = statuses.map(item => ({ ...item, pulls: shown.filter(pull => status(pull) === item.id) })).filter(({ pulls }) => !wanted || pulls.length);
  const inOrder = (pulls: PullRequest[], hidden?: ReadonlySet<string>) => grouping === "none" ? pulls
    : sections(pulls, grouping).filter(({ name }) => !hidden?.has(name)).flatMap(({ pulls }) => pulls);
  const shownUrls = (board ? lanes.flatMap(({ pulls }) => inOrder(pulls)) : inOrder(shown)).map(pull => pull.url).join(" ");
  const checkedUrls = picked.map(pull => pull.url).join(" ");
  // For the agent's `read_sidebar`.
  useEffect(() => {
    void invoke("set_sidebar", { sidebar: { shown: shownUrls.split(" "), checked: checkedUrls.split(" ") } });
  }, [shownUrls, checkedUrls]);
  const tab = activeTab(board ? card : tabs);
  const opened = tab && shownIn(tab);
  const find = (url: string) => pulls.find(pull => pull.url === url) ?? reads[url]?.pull;
  const open = opened ? find(opened) : undefined;
  // The checked ones, or else the one being read.
  const attached = picked.length ? picked : open ? [open] : [];
  const attachedKey = attached.map(pull => pull.url).join(" ");
  const labelNames = [...new Set(["자동 승인 위험 없음", ...pulls.flatMap(pull => pull.labels?.map(label => label.name) ?? [])])].sort();
  const unsorted = pulls.filter(pull => inGroup(pull, "unsorted")).length;

  /** Reads the pull request again and updates its row. */
  const load = useCallback(async (url: string) => {
    const set = (loading: boolean, error: string) => setReads(reads => ({ ...reads, [url]: { ...reads[url], loading, error } }));
    set(true, "");
    try {
      const { pull, details, images } = await invoke<{ pull: PullRequest; details: Omit<Details, "images">; images: string }>("read_details", { url });
      setPulls(pulls => pulls.map(item => item.url === pull.url ? { ...item, ...pull } : item));
      set(false, "");
      setReads(reads => ({ ...reads, [pull.url]: { pull, details: { ...details, images: bodyImages(images) }, loading: false, error: "" } }));
      setTabs(tabs => readdress(tabs, url, pull.url));
      setCard(card => readdress(card, url, pull.url));
    } catch (reason) {
      set(false, String(reason));
    }
  }, []);

  const show = useCallback((url: string) => {
    // The board has one dialog: a link in the chat goes on in it, and "back" returns.
    setOpened(tabs => board && activeTab(tabs) ? follow(tabs, url) : openTab(tabs, url));
    setDetached("");
    void load(url);
  }, [board, load]);

  const followLink = useCallback((url: string, newTab: boolean) => {
    if (newTab && !board) return show(url);
    setOpened(tabs => follow(tabs, url));
    void load(url);
  }, [board, load, show]);

  function step(tab: Tab, by: 1 | -1) {
    setOpened(tabs => move(tabs, by));
    void load(tab.urls[tab.at + by]);
  }

  function openCard(pull: PullRequest) {
    const pulls = lanes.find(({ pulls }) => pulls.includes(pull))?.pulls ?? [];
    setLane(inOrder(pulls, closed).map(({ url }) => url));
    show(pull.url);
  }

  function approved(pull: PullRequest) {
    setPulls(pulls => pulls.map(item => item.url === pull.url ? { ...item, ...pull } : item));
    setReads(reads => reads[pull.url] ? { ...reads, [pull.url]: { ...reads[pull.url], pull } } : reads);
    // For the list of those who approved.
    if (reads[pull.url]) void load(pull.url);
    setChecked(checked => new Set([...checked].filter(url => url !== pull.url)));
  }

  const ask = (text: string, about: PullRequest[]) => void agent.submit(text, about.map(mention));
  const write = (about: PullRequest[]) => ask("이 PR을 읽고 문서로 만들어 줘.", about);

  const setLabel = (url: string, name: string, on: boolean) =>
    void invoke<PullRequest[]>("set_label", { url, name, on }).then(setPulls, reason => setError(String(reason)));

  function switchView(board: boolean) {
    setBoard(board);
    setCard(noTabs);
    localStorage.setItem(boardKey, String(board));
  }

  function group(next: Grouping) {
    setGrouping(next);
    setClosed(new Set());
    localStorage.setItem(groupingKey, next);
  }

  /** In pixels: a share of the window would be another width in a window of another size. */
  function saveWidths() {
    for (const [name, panel] of [["list", listPanel], ["chat", chatPanel]] as const) {
      if (panel.current) localStorage.setItem(widthKey(name), String(Math.round(panel.current.getSize().inPixels)));
    }
  }

  function choosePeriod(next: Period) {
    setPeriod(next);
    if (next !== "range" || from || to) return;
    // WebKit shows today in an empty date field, which would look chosen. "sv" writes 2026-12-24.
    const now = new Date();
    setTo(now.toLocaleDateString("sv"));
    setFrom(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).toLocaleDateString("sv"));
  }

  function startTabDrag(button: number, id: number) {
    if (button !== 0) return;
    draggedTab.current = id;
    window.addEventListener("pointerup", () => { draggedTab.current = 0; }, { once: true });
  }

  async function openTabMenu(id: number) {
    draggedTab.current = 0; // The menu keeps the "pointerup" of a control-click.
    const menu = await Menu.new({ items: [
      { text: "현재 탭 닫기", action: () => setTabs(tabs => closeTab(tabs, id)) },
      { text: "다른 탭 모두 닫기", enabled: tabs.list.length > 1, action: () => setTabs(tabs => closeOthers(tabs, id)) },
    ] });
    await menu.popup();
  }

  function page(tab: Tab) {
    const url = shownIn(tab);
    const pull = find(url);
    const read = reads[url];
    const at = lane.indexOf(url);
    const nav = <div className="nav">
      <IconButton aria-label="뒤로" title="뒤로" disabled={tab.at < 1} onClick={() => step(tab, -1)}><ArrowLeft size={16} /></IconButton>
      <IconButton aria-label="앞으로" title="앞으로" disabled={tab.at >= tab.urls.length - 1} onClick={() => step(tab, 1)}><ArrowRight size={16} /></IconButton>
      {board && <>
        <IconButton aria-label="위 PR" title="위 PR" disabled={at < 1} onClick={() => followLink(lane[at - 1], false)}><ArrowUp size={16} /></IconButton>
        <IconButton aria-label="아래 PR" title="아래 PR" disabled={at < 0 || at === lane.length - 1} onClick={() => followLink(lane[at + 1], false)}><ArrowDown size={16} /></IconButton>
      </>}
    </div>;
    if (pull) return <PullView pull={pull} details={read?.details} loading={!!read?.loading} error={read?.error ?? ""} refresh={() => void load(url)} approve={() => setApproving([pull])}
      view={tab.view} setView={view => setOpened(tabs => setView(tabs, view))} nav={nav} openPull={followLink}
      write={agent.agent && pulls.includes(pull) ? () => write([pull]) : undefined}
      labels={labelNames} setLabel={pulls.includes(pull) ? (name, on) => setLabel(url, name, on) : undefined} />;
    return <section className="document">
      <header className="document-head">{nav}</header>
      {read?.error ? <p className="error" role="alert">{read.error} <a href={url}>브라우저에서 열기</a></p> : <p className="list-empty">PR을 불러오는 중…</p>}
    </section>;
  }

  const row = (pull: PullRequest) => (
    <li key={pull.url} data-status={status(pull)} data-open={pull.url === opened || undefined} data-approved={approvedByMe(pull) || undefined}>
      <Checkbox aria-label={`${pull.title} 선택`} checked={checked.has(pull.url)} onChange={() => setChecked(toggled(checked, pull.url))} />
      <button type="button" aria-current={pull.url === opened || undefined} onClick={() => board ? openCard(pull) : show(pull.url)}>
        {pull.viewerCommented && <span className="list-commented" role="img" aria-label="내 댓글 있음" title="내 댓글 있음" />}
        {pull.document && <span className="list-document" role="img" aria-label="문서 있음" title="문서 있음" />}
        <span className="list-times">
          <span title={ago(pull.createdAt)}>생성 {clock(pull.createdAt)}</span>
          <span title={clock(pull.updatedAt)}>변경 {ago(pull.updatedAt)}</span>
        </span>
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
    </li>
  );

  const rows = (pulls: PullRequest[]) => grouping === "none" ? <ul>{pulls.map(row)}</ul> : sections(pulls, grouping).map(({ name, pulls }) => (
    <section key={name} aria-label={name}>
      <h2><button type="button" aria-expanded={!closed.has(name)} onClick={() => setClosed(toggled(closed, name))}>
        <ChevronRight size={14} aria-hidden="true" /><span>{name}</span> <span>{pulls.length}</span>
      </button></h2>
      {!closed.has(name) && <ul>{pulls.map(row)}</ul>}
    </section>
  ));

  const empty = !shown.length && !error && <p className="list-empty">{loading ? "GitHub에서 불러오는 중…" : pulls.length ? "조건에 맞는 PR이 없습니다." : "리뷰를 기다리는 PR이 없습니다."}</p>;

  const head = (
    <div className="list-head">
      <Input type="search" aria-label="PR 찾기" placeholder="제목, 저장소, 작성자, 라벨" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="list-filters" role="group" aria-label="분류">
        {filters.map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
          {item.label} <span>{found.filter(pull => inGroup(pull, item.id)).length}</span>
        </button>)}
      </div>
      <div className="list-grouping">
        <Select aria-label="상태" value={wanted} onChange={event => setWanted(event.target.value as Status | "")}>
          <option value="">모든 상태 {searched.length}</option>
          {statuses.map(item => <option key={item.id} value={item.id}>{item.label} {searched.filter(pull => status(pull) === item.id).length}</option>)}
        </Select>
        <Select aria-label="묶어 보기" value={grouping} onChange={event => group(event.target.value as Grouping)}>
          {groupings.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </Select>
        <Select aria-label="기간" title="마지막 변경 시각 기준" value={period} onChange={event => choosePeriod(event.target.value as Period)}>
          {periods.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </Select>
        {period === "range" && <div className="list-range" role="group" aria-label="날짜 선택">
          <Input type="date" aria-label="시작일" value={from} max={to} onChange={event => setFrom(event.target.value)} /> ~
          <Input type="date" aria-label="종료일" value={to} min={from} onChange={event => setTo(event.target.value)} />
        </div>}
        {groups && <>
          <Button variant="ghost" size="sm" disabled={groups.every(({ name }) => closed.has(name))}
            onClick={() => setClosed(new Set(groups.map(({ name }) => name)))}><ChevronsDownUp />모두 접기</Button>
          <Button variant="ghost" size="sm" disabled={!closed.size} onClick={() => setClosed(new Set())}><ChevronsUpDown />모두 펴기</Button>
        </>}
      </div>
      {picked.length > 0 && <p className="list-picked">{picked.length}건 선택
        <button type="button" aria-pressed={onlyChecked} onClick={() => setOnlyChecked(!onlyChecked)}>{onlyChecked ? "전체 목록 보기" : "선택한 것만 보기"}</button>
        {picked.some(canApprove) && <button type="button" onClick={() => setApproving(picked.filter(canApprove))}>{picked.filter(canApprove).length}건 승인</button>}
        <button type="button" onClick={() => { setChecked(new Set()); setOnlyChecked(false); }}>해제</button></p>}
    </div>
  );

  return (
    <main className="reviews">
      <DocumentBar>
        <h1>리뷰 요청 <span>{pulls.filter(pull => pull.state === "OPEN").length}</span></h1>
        <div className="list-filters" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={!board} onClick={() => switchView(false)}><List size={14} aria-hidden="true" />목록</button>
          <button type="button" aria-pressed={board} onClick={() => switchView(true)}><Columns3 size={14} aria-hidden="true" />보드</button>
        </div>
        <Toolbar aria-label="에이전트에게 맡기기">
          <Button variant="outline" size="sm" disabled={!agent.agent || !unsorted}
            onClick={() => ask("아직 분류하지 않은 PR을 모두 분류해 줘. 끝나면 지금 볼 것만 이유와 함께 알려 줘.", [])}>미분류 {unsorted}건 분류</Button>
          <Button variant="outline" size="sm" disabled={!agent.agent || !attached.length} onClick={() => write(attached)}>문서 만들기</Button>
          <Button variant="outline" size="sm" disabled={!agent.agent || !attached.length}
            onClick={() => ask("이 PR의 리뷰 초안을 써 줘. 파일과 줄을 짚고, GitHub에는 아직 올리지 마.", attached)}>리뷰 초안</Button>
          <Button size="sm" title={refreshed && `${refreshed}에 갱신함`} disabled={loading} onClick={() => void refresh()}>
            <RefreshCw className={loading ? "spin" : undefined} />{loading ? "갱신 중…" : "갱신"}
          </Button>
          <IconButton aria-label="설정" title="설정" onClick={() => setSettings(true)}><Settings size={16} /></IconButton>
        </Toolbar>
      </DocumentBar>
      <ResizablePanelGroup orientation="horizontal" className="reviews-panels" onLayoutChanged={(_, { isUserInteraction }) => { if (isUserInteraction) saveWidths(); }}>
        {board ? <ResizablePanel id="board" minSize="320px">
          <section className="list" aria-label="PR 보드" inert={!!tab}>
            {head}
            {error && <p className="error" role="alert">{error}</p>}
            {shown.length > 0 && <div className="board">
              {lanes.map(({ id, label, pulls }) => <section key={id} data-status={id} aria-label={label}>
                <header><StatusLabel id={id} /> {pulls.length}</header>
                <div className="list-rows">{rows(pulls)}</div>
              </section>)}
            </div>}
            {empty}
          </section>
          {tab && <CardDialog close={() => setCard(noTabs)}>{page(tab)}</CardDialog>}
        </ResizablePanel> : <>
        <ResizablePanel id="list" panelRef={listPanel} defaultSize={widths.list} minSize="260px" groupResizeBehavior="preserve-pixel-size">
          <section className="list" aria-label="PR 목록">
            {head}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="list-rows">
              {rows(shown)}
            </div>
            {empty}
          </section>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="document" minSize="320px">
          <div className="pane">
            {tabs.list.length > 0 && <div className="pane-tabs" role="group" aria-label="열린 PR">
              {tabs.list.map(tab => {
                const url = shownIn(tab);
                const pull = find(url);
                const name = `#${url.split("/").pop()} ${pull?.title ?? ""}`;
                return <div key={tab.id} data-active={tab.id === tabs.active || undefined} data-status={pull && status(pull)}
                  onContextMenu={event => { event.preventDefault(); void openTabMenu(tab.id); }}
                  onPointerMove={event => {
                    const dragged = draggedTab.current;
                    if (event.buttons === 1 && dragged && dragged !== tab.id) setTabs(tabs => moveTab(tabs, dragged, tab.id));
                  }}>
                  <button type="button" aria-pressed={tab.id === tabs.active} title={name} onPointerDown={event => startTabDrag(event.button, tab.id)} onClick={() => setTabs({ ...tabs, active: tab.id })}>{name}</button>
                  <button type="button" aria-label={`${name} 탭 닫기`} onClick={() => setTabs(closeTab(tabs, tab.id))}><X size={13} /></button>
                </div>;
              })}
              {tabs.list.length > 1 && <button type="button" className="pane-close" onClick={() => setTabs(noTabs)}>모두 닫기</button>}
            </div>}
            {/* Not in the order of the tabs: moving a page in the DOM would reload its document and lose its scroll. */}
            {[...tabs.list].sort((a, b) => a.id - b.id).map(tab => <div key={tab.id} className="pane-page" hidden={tab.id !== tabs.active}>{page(tab)}</div>)}
            {!tabs.list.length && <p className="list-empty">목록에서 PR을 고르세요.</p>}
          </div>
        </ResizablePanel>
        </>}
        <ResizableHandle />
        <ResizablePanel id="chat" panelRef={chatPanel} defaultSize={widths.chat} minSize="280px" groupResizeBehavior="preserve-pixel-size">
          <AgentChat agent={agent} attached={detached === attachedKey ? [] : attached.map(mention)} detach={() => setDetached(attachedKey)} openPull={show} restart={() => setConversation(conversation + 1)} />
        </ResizablePanel>
      </ResizablePanelGroup>
      {approving.length > 0 && <ApproveDialog pulls={approving} approved={approved} close={() => setApproving([])} />}
      {settings && <SettingsDialog pulls={refreshed ? pulls : undefined} saved={() => void refresh()} close={() => setSettings(false)} />}
    </main>
  );
}
