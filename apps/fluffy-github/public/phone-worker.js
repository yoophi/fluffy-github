// Only for notifications. It keeps no page or document: those need the login, and nothing may stay on the phone.
self.addEventListener("push", event => {
  const { title, body, url } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, tag: `${title} ${url}`, icon: "/phone-icon.png", data: url }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow(url ? `/?pull=${encodeURIComponent(url)}` : "/?chat");
    open.postMessage(url);
    return open.focus();
  })());
});
