// The service worker of the demo: it only shows pushes from the demo Worker and opens their page, as the push and
// notificationclick handlers of the club's sw.js. It caches nothing, so a demo page is always the deployed one.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Climbing", body: event.data?.text() ?? "" };
  }
  if (data.silent === true) return;
  event.waitUntil(
    self.registration.showNotification(data.title || "Climbing", {
      body: data.body,
      icon: data.icon || "/static/favicon/android-chrome-192x192.png",
      badge: data.badge,
      tag: data.tag,
      requireInteraction: data.requireInteraction === true,
      data: data.data ?? {},
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only a path of this site opens: a push never sends the browser elsewhere.
  const path = String(event.notification.data?.url ?? "/");
  const target = new URL(path.startsWith("/") && !path.startsWith("//") ? path : "/", self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === target.origin);
      if (open) return open.navigate(target.href).then((client) => (client ?? open).focus());
      return self.clients.openWindow(target.href);
    }),
  );
});
