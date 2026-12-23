import { afterEach, expect, it, vi } from "vitest";
import { openNotification, receive } from "../../sw/push";

afterEach(() => vi.unstubAllGlobals());

const notification = { title: "Members only", tag: "n1", data: { url: "/crew" } };
const answer = (body: object) => Response.json({ status: "delivered", body: JSON.stringify(body) });
function worker(windows: object[] = []) {
  return {
    location: { origin: "https://club.example" },
    registration: { pushManager: { getSubscription: async () => ({ endpoint: "https://push.example/device" }) }, showNotification: vi.fn() },
    clients: { matchAll: async () => windows, openWindow: vi.fn() },
  };
}
const push = async (self: ReturnType<typeof worker>, data: object | null) =>
  receive(self as never, { data: data && { json: () => data } } as never);

it("shows the text that the site gives to this member, and nothing else", async () => {
  const self = worker();
  const fetch = vi.fn(async () => answer({ ok: true, notification }));
  vi.stubGlobal("fetch", fetch);
  await push(self, { id: "n1" });
  expect(JSON.parse((fetch.mock.calls as unknown as [string, RequestInit][])[0]![1].body as string)).toEqual({ action: "details", id: "n1", endpoint: "https://push.example/device" });
  expect(self.registration.showNotification).toHaveBeenCalledExactlyOnceWith("Members only", notification);
});

it("shows nothing when the member is gone, the answer is for another message, or the phone is offline", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const self = worker();
  const answers = [
    async () => new Response(null, { status: 403 }),
    async () => answer({ ok: false }),
    async () => answer({ ok: true, notification: { ...notification, tag: "other" } }),
    async () => new Response("broken"),
    async () => Promise.reject(new TypeError("offline")),
  ];
  for (const fetch of answers) {
    vi.stubGlobal("fetch", fetch);
    // A text inside of the message itself never shows.
    await push(self, { id: "n1", ...notification });
  }
  expect(self.registration.showNotification).not.toHaveBeenCalled();
});

it("opens the page of a notification in the window that is there, and no other site", async () => {
  vi.stubGlobal("navigator", { locks: { query: async () => ({ held: [] }) } });
  const window = { focus: vi.fn(), navigate: vi.fn() };
  const click = (url: string, self: ReturnType<typeof worker>) =>
    openNotification(self as never, { notification: { close: vi.fn(), data: { url } } } as never);
  await click("/crew", worker([window]));
  expect(window.navigate).toHaveBeenCalledWith("https://club.example/crew");
  const alone = worker();
  await click("/memes", alone);
  await click("https://example.org/", alone);
  expect(alone.clients.openWindow).toHaveBeenCalledExactlyOnceWith("https://club.example/memes");
});
