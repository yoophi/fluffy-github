export type View = "details" | "diff" | "document";
/** A tab and the pull requests visited in it, as in a browser: `at` is the one shown. */
export type Tab = { id: number; urls: string[]; at: number; view: View };
export type Tabs = { list: Tab[]; active: number };

export const noTabs: Tabs = { list: [], active: 0 };

export const shownIn = (tab: Tab) => tab.urls[tab.at];
export const activeTab = (tabs: Tabs) => tabs.list.find(tab => tab.id === tabs.active);

const change = (tabs: Tabs, next: (tab: Tab) => Tab): Tabs =>
  ({ ...tabs, list: tabs.list.map(tab => tab.id === tabs.active ? next(tab) : tab) });

/** Goes to the tab that shows the pull request, or opens one at the end. */
export function openTab(tabs: Tabs, url: string): Tabs {
  const found = tabs.list.find(tab => shownIn(tab) === url);
  if (found) return { ...tabs, active: found.id };
  const id = Math.max(0, ...tabs.list.map(tab => tab.id)) + 1;
  return { list: [...tabs.list, { id, urls: [url], at: 0, view: "details" }], active: id };
}

/** Follows a link in the active tab, dropping the ones ahead that were left with "back". */
export const follow = (tabs: Tabs, url: string) => change(tabs, tab => shownIn(tab) === url ? tab
  : { ...tab, urls: [...tab.urls.slice(0, tab.at + 1), url], at: tab.at + 1, view: "details" });

export const move = (tabs: Tabs, step: 1 | -1) => change(tabs, tab => ({ ...tab, at: Math.min(Math.max(tab.at + step, 0), tab.urls.length - 1), view: "details" }));

export const setView = (tabs: Tabs, view: View) => change(tabs, tab => ({ ...tab, view }));

/** Closing the active tab shows its right neighbour, or the left one at the end. */
export function closeTab(tabs: Tabs, id: number): Tabs {
  const index = tabs.list.findIndex(tab => tab.id === id);
  const list = tabs.list.filter(tab => tab.id !== id);
  return { list, active: tabs.active === id ? (list[index] ?? list[index - 1])?.id ?? 0 : tabs.active };
}

export const closeOthers = (tabs: Tabs, id: number): Tabs => ({ list: tabs.list.filter(tab => tab.id === id), active: id });

/** Puts a tab in the place of another one, which moves aside. */
export function moveTab(tabs: Tabs, id: number, to: number): Tabs {
  const list = tabs.list.filter(tab => tab.id !== id);
  list.splice(tabs.list.findIndex(tab => tab.id === to), 0, ...tabs.list.filter(tab => tab.id === id));
  return { ...tabs, list };
}

/** A renamed repository answers with its new address. */
export const readdress = (tabs: Tabs, from: string, to: string): Tabs =>
  from === to ? tabs : { ...tabs, list: tabs.list.map(tab => ({ ...tab, urls: tab.urls.map(url => url === from ? to : url) })) };
