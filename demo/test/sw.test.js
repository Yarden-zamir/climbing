import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");

it("requires a fresh, successful, matching receipt lookup before each display", async () => {
  const id = crypto.randomUUID();
  const notification = { title: "Members only", tag: id, data: { url: "/crew/" } };
  const endpoint = "https://push.example/device";
  const delivered = body => Response.json({ status: "delivered", upstreamStatus: 200, body: JSON.stringify(body) });
  const fetch = vi.fn()
    .mockResolvedValueOnce(delivered({ ok: true, notification }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(delivered({ ok: false }))
    .mockResolvedValueOnce(delivered({ ok: true, notification: { ...notification, tag: "unrelated" } }))
    .mockResolvedValueOnce(new Response("broken"))
    .mockRejectedValueOnce(new Error("offline"));
  const showNotification = vi.fn();
  const listeners = {};
  const self = {
    addEventListener: (name, run) => { listeners[name] = run; },
    registration: { pushManager: { getSubscription: async () => ({ endpoint }) }, showNotification },
  };
  runInNewContext(script, { self, fetch });
  const push = data => new Promise(resolve => listeners.push({ data: { json: () => data }, waitUntil: resolve }));
  await push(notification);
  expect(fetch).not.toHaveBeenCalled();
  await push({ id });
  expect(fetch).toHaveBeenCalledWith("/_kitshn/hook/push", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "x-kitshn-requested": "1", "content-type": "application/json" },
    body: JSON.stringify({ action: "details", id, endpoint }),
  });
  expect(showNotification).toHaveBeenCalledExactlyOnceWith(notification.title, notification);
  showNotification.mockClear();
  for (let i = 0; i < 6; i++) await push({ id, ...notification });
  expect(fetch).toHaveBeenCalledTimes(7);
  expect(showNotification).not.toHaveBeenCalled();
});
