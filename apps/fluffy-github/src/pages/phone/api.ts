import type { PullRequest } from "../../entities/pull-request";

export type Job = { url: string; state: "waiting" | "asked" | "done" | "unsaved" };
export type Device = { endpoint: string; requests: boolean };
export type Shown = { pulls: PullRequest[]; jobs: Job[]; devices: Device[]; push_key: string };

const reasons: Record<number, string> = {
  403: "Mac의 앱이 이 로그인을 받지 않습니다. 앱 설정의 원격 접속을 확인하세요.",
  404: "목록이나 문서에서 찾지 못했습니다.",
  429: "이미 5건을 만들고 있습니다. 끝난 뒤에 다시 요청하세요.",
};

/** Asks the app on the Mac. */
export async function api(path: string, method = "GET", body?: unknown): Promise<Response> {
  const response = await fetch(`/api/${path}`, {
    method, redirect: "manual", ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => { throw new Error("연결하지 못했습니다. 네트워크를 확인하세요."); });
  // The login ended: Access answers with its own page, which only the whole window can show.
  if (response.type === "opaqueredirect" || response.status === 401) {
    location.reload();
    return new Promise(() => {});
  }
  if (response.ok) return response;
  throw new Error(reasons[response.status] ?? (response.status >= 502 ? "Mac에 닿지 못했습니다. 앱과 터널이 켜져 있는지 확인하세요." : `Mac의 앱이 ${response.status}로 답했습니다.`));
}
