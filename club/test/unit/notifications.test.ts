/** Turning notifications on in a browser that has a subscription already. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ALL_TOPICS, subscribe } from "../../src/notifications";
import { askDevice } from "../../src/site";

vi.mock("../../src/site", () => ({ askDevice: vi.fn() }));

const KEY = "AQID"; // base64url of the bytes 1, 2, 3
const subscription = (endpoint: string, key: number[]) => ({
  endpoint,
  expirationTime: null,
  options: { applicationServerKey: new Uint8Array(key).buffer },
  toJSON: () => ({ keys: {} }),
  unsubscribe: vi.fn(async () => true),
});
let current: ReturnType<typeof subscription>;
/** The device of each endpoint that the Worker knows, by the member who has it. */
let owners: Record<string, string>;
beforeEach(() => {
  owners = {};
  vi.mocked(askDevice).mockImplementation((async (payload: { action: string; endpoint?: string; subscription?: { endpoint: string } }) => {
    if (payload.action === "key") return { publicKey: KEY };
    if (payload.action === "status") return { subscribed: owners[payload.endpoint!] === "me" };
    const { endpoint } = payload.subscription!;
    if (owners[endpoint] && owners[endpoint] !== "me") throw new Error("This device belongs to another member.");
    owners[endpoint] = "me";
    return { subscribed: true };
  }) as never);
  const pushManager = { getSubscription: async () => current, subscribe: vi.fn(async () => subscription("new", [1, 2, 3])) };
  vi.stubGlobal("Notification", { requestPermission: async () => "granted" });
  vi.stubGlobal("navigator", { serviceWorker: { ready: Promise.resolve({ pushManager }), getRegistration: async () => ({ pushManager }) } });
  vi.stubGlobal("localStorage", { getItem: () => "device_1", setItem: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

it("makes a new subscription when the one of this browser belongs to another member", async () => {
  current = subscription("shared", [1, 2, 3]);
  owners.shared = "somebody else";
  await subscribe(ALL_TOPICS);
  expect(current.unsubscribe).toHaveBeenCalledOnce();
  expect(owners).toEqual({ shared: "somebody else", new: "me" });
});

it("makes a new subscription when the old app made the one of this browser", async () => {
  current = subscription("old", [9]);
  await subscribe(ALL_TOPICS);
  expect(current.unsubscribe).toHaveBeenCalledOnce();
  expect(owners).toEqual({ new: "me" });
});

it("keeps the subscription of this member when they change what they want to hear", async () => {
  current = subscription("mine", [1, 2, 3]);
  owners.mine = "me";
  await subscribe({ ...ALL_TOPICS, meme_uploaded: false });
  expect(current.unsubscribe).not.toHaveBeenCalled();
  expect(owners).toEqual({ mine: "me" });
});
