import { Button, Checkbox } from "@yoophi/app-kit-react";
import { useEffect, useState } from "react";
import { api, type Shown } from "./api";

const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const registration = () => navigator.serviceWorker.register("/phone-worker.js");

/** Notifications on this phone. The Mac keeps the address to send them to, so taking it off there ends them too. */
export function Notifications({ shown, changed }: { shown: Shown; changed: () => Promise<void> }) {
  const [endpoint, setEndpoint] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const device = shown.devices.find(device => device.endpoint === endpoint);

  useEffect(() => {
    if (supported) void registration().then(found => found.pushManager.getSubscription()).then(found => setEndpoint(found?.endpoint), reason => setError(String(reason)));
  }, []);

  const run = (work: () => Promise<void>) => async () => {
    setBusy(true);
    setError("");
    try {
      await work();
      await changed();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const save = async (subscription: PushSubscription, requests: boolean) => {
    const { endpoint, keys } = subscription.toJSON();
    await api("devices", "POST", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, requests });
    setEndpoint(endpoint);
  };

  const turnOn = run(async () => {
    // First: Safari asks only right after a tap.
    if (await Notification.requestPermission() !== "granted") throw new Error("알림이 막혀 있습니다. 핸드폰 설정에서 이 앱의 알림을 허용하세요.");
    const { pushManager } = await registration();
    // An old one may be for another key.
    await (await pushManager.getSubscription())?.unsubscribe();
    await save(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(shown.push_key) }), false);
  });

  const turnOff = run(async () => {
    await api("devices", "DELETE", { endpoint });
    await (await (await registration()).pushManager.getSubscription())?.unsubscribe();
    setEndpoint(undefined);
  });

  const setRequests = (requests: boolean) => run(async () => {
    const found = await (await registration()).pushManager.getSubscription();
    if (found) await save(found, requests);
  })();

  return <section className="phone-notices" aria-label="알림">
    {!supported ? <p>알림을 받으려면 공유 메뉴에서 <b>홈 화면에 추가</b>한 뒤 홈 화면의 아이콘으로 여세요.</p>
      : device ? <>
        <label><Checkbox checked={device.requests} disabled={busy} onChange={() => void setRequests(!device.requests)} />새 리뷰 요청도 알림</label>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void turnOff()}>알림 끄기</Button>
      </> : <>
        <p>문서나 에이전트의 답이 나오면 알려 드립니다.</p>
        <Button size="sm" disabled={busy} onClick={() => void turnOn()}>알림 켜기</Button>
      </>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
