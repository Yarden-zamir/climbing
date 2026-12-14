// The service worker of the demo, at /sw.js. It keeps the push, notification click and message handlers of the club
// app's sw.js, and drops its fetch handler: that one cached /api/* and the pages for offline use, but in the demo
// /api/* never reaches the network (demo/shim.js answers it) and a cached page or /_kitshn/ answer would outlive a
// deploy or a sign-out. So every request goes to the network as the page sends it.
const NOTIFICATION_TAG = "climbing-notification";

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

self.addEventListener("push", (event) => {
  let pushData = {};
  if (event.data) {
    try {
      pushData = event.data.json();
    } catch (error) {
      console.error("Service Worker: Failed to parse push data:", error);
    }
  }
  // Silent pushes are subscription probes (health check, validation): never show them.
  if (pushData.silent === true || pushData.tag === "health_check" || pushData.data?.type === "health_check") return;

  const { originalActions, ...webNotificationFeatures } = pushData.data?.webNotificationFeatures || {};
  const notificationData = {
    title: "Climbing App",
    body: "You have a new notification",
    icon: "/static/favicon/android-chrome-192x192.png",
    badge: "/static/favicon/favicon-32x32.png",
    tag: NOTIFICATION_TAG,
    requireInteraction: false,
    data: { url: "/" },
    ...pushData,
    ...webNotificationFeatures,
  };
  event.waitUntil(self.registration.showNotification(notificationData.title, notificationData));
});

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
