// The service worker of the demo, at /sw.js. It keeps the push, notification click and message handlers of the club
// app's sw.js, and drops its fetch handler: that one cached /api/* and the pages for offline use, but in the demo
// /api/* never reaches the network (demo/shim.js answers it) and a cached page or /_kitshn/ answer would outlive a
// deploy or a sign-out. So every request goes to the network as the page sends it.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  // Drop any cache that an earlier worker of this origin made.
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Web Push carries only an opaque receipt. The hook requires a current use grant on every delivery.
async function receive(event) {
  try {
    const { id } = event.data.json();
    if (typeof id !== "string" || id.length !== 36) return;
    const subscription = await self.registration.pushManager.getSubscription();
    if (!subscription) return;
    const response = await fetch("/_kitshn/hook/push", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json", "x-kitshn-requested": "1" },
      body: JSON.stringify({ action: "details", id, endpoint: subscription.endpoint }),
    });
    if (!response.ok) return;
    const result = await response.json();
    if (result.status !== "delivered") return;
    const { ok, notification } = JSON.parse(result.body);
    if (ok === true && notification?.tag === id)
      await self.registration.showNotification(notification.title, notification);
  } catch {
    // A missing session, network failure or malformed answer gives us nothing to display.
  }
}

self.addEventListener("push", (event) => event.waitUntil(receive(event)));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const clickedAction = event.action
    ? (data.webNotificationFeatures?.originalActions || []).find((action) => action.action === event.action)
    : null;
  const urlToOpen = new URL(clickedAction?.data?.url || data.url || "/", self.location.origin).href;
  const sameOrigin = new URL(urlToOpen).origin === self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clientList) => {
      const existing = clientList.find((client) => client.url.startsWith(self.location.origin));
      if (existing && sameOrigin) {
        await existing.focus();
        if ("navigate" in existing && existing.url !== urlToOpen) return existing.navigate(urlToOpen);
        return existing;
      }
      // A push never opens another site.
      if (sameOrigin && self.clients.openWindow) return self.clients.openWindow(urlToOpen);
    }),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
