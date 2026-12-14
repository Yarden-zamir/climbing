import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { handle, type Env } from "../src/index.ts";
import type { Fetcher } from "../src/meta.ts";
import { vapidKeys } from "../src/push.ts";

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );

/** A VAPID key as scripts/generate_vapid_keys.py writes it: the base64 of a PKCS8 PEM file. */
async function vapidKeyB64(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  const body = b64(der).replace(/(.{64})/g, "$1\n");
  return btoa(`-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n`);
}

/** A browser subscription: its ECDH key pair and auth secret stay here, so a test can decrypt what it receives. */
async function browser(endpoint: string) {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const publicRaw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    pair,
    publicRaw,
    auth,
    subscription: { endpoint, expirationTime: null, keys: { p256dh: b64(publicRaw), auth: b64(auth) } },
  };
}

const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bits: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt, info },
      await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]),
      bits,
    ),
  );
const bytes = (text: string) => new TextEncoder().encode(text);

/** RFC 8291 on the browser side: what the service worker would read from the push body. */
async function decrypt(body: Uint8Array, device: Awaited<ReturnType<typeof browser>>): Promise<unknown> {
  const salt = body.slice(0, 16);
  const idLength = body[20]!;
  const serverPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const serverKey = await crypto.subtle.importKey("raw", serverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: serverKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, device.pair.privateKey, 256),
  );
  const keyInfo = new Uint8Array([...bytes("WebPush: info\0"), ...device.publicRaw, ...serverPublic]);
  const ikm = await hkdf(device.auth, shared, keyInfo, 256);
  const cek = await hkdf(salt, ikm, bytes("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, bytes("Content-Encoding: nonce\0"), 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const padded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ciphertext));
  let end = padded.length - 1;
  while (padded[end] === 0) end--;
  expect(padded[end]).toBe(2); // the last-record delimiter
  return JSON.parse(new TextDecoder().decode(padded.slice(0, end)));
}

const envelope = (hook: string, payload: unknown, name: string | null = "Dana") => ({
  actor: { principalId: name === null ? null : "member-dana", name, kind: "member", sets: [] },
  cardId: "climbing-demo",
  hook,
  at: "2026-12-10T10:00:00.000Z",
  payload,
});

const post = (path: string, body: unknown) =>
  new Request(`https://climbing-demo-api.example.com${path}`, { method: "POST", body: JSON.stringify(body) });

interface Sent {
  readonly endpoint: string;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array;
}

function pushService(statusOf: (endpoint: string) => number) {
  const sent: Sent[] = [];
  const fetcher: Fetcher = async (input, init) => {
    sent.push({ endpoint: input, headers: init.headers as Record<string, string>, body: init.body as Uint8Array });
    return new Response(null, { status: statusOf(input) });
  };
  return { sent, fetcher };
}

const noFetch: Fetcher = () => Promise.reject(new Error("no fetch expected"));

describe("push", () => {
  let testEnv: Env;
  beforeEach(async () => {
    const kv = (env as unknown as Env).PUSH_DEVICES;
    for (const { name } of (await kv.list()).keys) await kv.delete(name);
    testEnv = { PUSH_DEVICES: kv, VAPID_PRIVATE_KEY_B64: await vapidKeyB64(), VAPID_SUBJECT: "mailto:test@example.com" };
  });

  async function subscribe(endpoint: string, preferences?: Record<string, boolean>) {
    const device = await browser(endpoint);
    const answer = await handle(
      post("/push", envelope("push", { action: "subscribe", subscription: device.subscription, deviceId: "device-0123456789", preferences })),
      testEnv,
      noFetch,
    );
    expect(await answer.json()).toMatchObject({ ok: true, subscribed: true });
    return device;
  }

  async function receipt(request: Sent, device: Awaited<ReturnType<typeof browser>>) {
    const data = await decrypt(request.body, device);
    expect(data).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    return envelope("push", { action: "details", endpoint: request.endpoint, ...data as { id: string } });
  }

  async function details(body: unknown) {
    const answer = await handle(post("/push", body), testEnv, noFetch);
    return await answer.json() as { ok: boolean; notification?: unknown };
  }

  it("hands out the public key that matches the private PEM key", async () => {
    const answer = await handle(post("/push", envelope("push", { action: "key" })), testEnv, noFetch);
    const { publicKey } = (await answer.json()) as { publicKey: string };
    expect(fromB64url(publicKey)).toHaveLength(65);
    expect(publicKey).toBe((await vapidKeys(testEnv.VAPID_PRIVATE_KEY_B64!, "x")).publicKey);
  });

  it("says so when the Worker card holds no VAPID key", async () => {
    const bare: Env = { PUSH_DEVICES: testEnv.PUSH_DEVICES };
    const answer = await handle(post("/push", envelope("push", { action: "key" })), bare, noFetch);
    expect(await answer.json()).toEqual({ ok: false, error: "Push notifications are not configured." });
    expect((await handle(post("/push/send", envelope("notify", { type: "meme_uploaded", memeId: "m1" })), bare, noFetch)).status).toBe(503);
  });

  it("sends an encrypted, VAPID-signed notification that the browser can read", async () => {
    const device = await subscribe("https://fcm.googleapis.com/fcm/send/abc");
    const { sent, fetcher } = pushService(() => 201);
    const answer = await handle(
      post("/push/send", envelope("notify", {
        type: "album_created",
        title: "Crag day",
        url: "https://photos.app.goo.gl/abc",
        crew: ["Ari", "Bo", "Cy", "Dee"],
        imageUrl: "https://lh3.googleusercontent.com/pw/abc=s0",
      })),
      testEnv,
      fetcher,
    );
    expect(await answer.json()).toEqual({ sent: 1, failed: 0, removed: 0, skipped: 0 });
    const [request] = sent;
    expect(request!.endpoint).toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(request!.headers["content-encoding"]).toBe("aes128gcm");

    // RFC 8292: a JWT for the push service's origin, signed by the key that the browser subscribed with.
    const vapid = await vapidKeys(testEnv.VAPID_PRIVATE_KEY_B64!, "x");
    const authorization = request!.headers["authorization"]!;
    expect(authorization).toContain(`k=${vapid.publicKey}`);
    const jwt = authorization.slice("vapid t=".length, authorization.indexOf(","));
    const [header, claims, signature] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(fromB64url(claims)))).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "mailto:test@example.com",
    });
    const verifyKey = await crypto.subtle.importKey("raw", fromB64url(vapid.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(
      await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, fromB64url(signature), bytes(`${header}.${claims}`)),
    ).toBe(true);

    const message = await receipt(request!, device);
    expect((await details(message)).notification).toEqual({
      title: "🧗‍♂️ New Album: Crag day",
      body: "Dana added an album with Ari, Bo, Cy and 1 more",
      icon: "/static/favicon/android-chrome-192x192.png",
      badge: "/static/favicon/favicon-32x32.png",
      tag: expect.stringMatching(/^[0-9a-f-]{36}$/),
      requireInteraction: false,
      data: { url: "/albums?album=https%3A%2F%2Fphotos.app.goo.gl%2Fabc" },
    });
  });

  it("checks the site, subscriber and active device before it returns any details", async () => {
    const device = await subscribe("https://fcm.googleapis.com/a");
    const { sent, fetcher } = pushService(() => 201);
    await handle(post("/push/send", envelope("notify", {
      type: "crew_member_added", name: "Ari", imageUrl: "/_kitshn/uploads/private",
    })), testEnv, fetcher);
    const message = await receipt(sent[0]!, device);
    expect((await details(message)).notification).toMatchObject({ icon: "/static/favicon/android-chrome-192x192.png" });
    for (const change of [
      { actor: { ...message.actor, principalId: null } },
      { actor: { ...message.actor, principalId: "someone-else" } },
      { hook: "notify" },
      { cardId: "app-climbing-999493699-demo-prod" },
    ]) expect(await details({ ...message, ...change })).toEqual({ ok: false, error: expect.any(String) });
    await handle(post("/push", envelope("push", { action: "unsubscribe", endpoint: device.subscription.endpoint })), testEnv, noFetch);
    expect(await details(message)).toEqual({ ok: false, error: "Notification unavailable." });
  });

  it("refuses an expired receipt even while the record is still in KV", async () => {
    const device = await subscribe("https://fcm.googleapis.com/a");
    const { sent, fetcher } = pushService(() => 201);
    await handle(post("/push/send", envelope("notify", { type: "meme_uploaded", memeId: "m1" })), testEnv, fetcher);
    const message = await receipt(sent[0]!, device);
    const kv = testEnv.PUSH_DEVICES;
    const [key] = (await kv.list({ prefix: "site:climbing-demo:notice:" })).keys;
    expect(key!.expiration).toBeGreaterThan(Date.now() / 1000);
    const notice = await kv.get<Record<string, unknown>>(key!.name, "json");
    await kv.put(key!.name, JSON.stringify({ ...notice, expires: Date.now() - 1 }));
    expect(await details(message)).toEqual({ ok: false, error: "Notification unavailable." });
  });

  it("deletes a device whose push service says it is gone, and skips one that opted out", async () => {
    await subscribe("https://fcm.googleapis.com/gone");
    await subscribe("https://fcm.googleapis.com/kept");
    await subscribe("https://fcm.googleapis.com/quiet", { meme_uploaded: false });
    const { sent, fetcher } = pushService((endpoint) => (endpoint.endsWith("/gone") ? 410 : 201));
    const answer = await handle(post("/push/send", envelope("notify", { type: "meme_uploaded", memeId: "m1" })), testEnv, fetcher);
    expect(await answer.json()).toEqual({ sent: 1, failed: 0, removed: 1, skipped: 1 });
    expect(sent.map((each) => each.endpoint).sort()).toEqual(["https://fcm.googleapis.com/gone", "https://fcm.googleapis.com/kept"]);
    const status = async (endpoint: string) =>
      (await (await handle(post("/push", envelope("push", { action: "status", endpoint })), testEnv, noFetch)).json()) as { subscribed: boolean };
    expect((await status("https://fcm.googleapis.com/gone")).subscribed).toBe(false);
    expect((await status("https://fcm.googleapis.com/kept")).subscribed).toBe(true);
  });

  it("takes the creator from kitshn's envelope, never from the page", async () => {
    const device = await subscribe("https://fcm.googleapis.com/a");
    const { sent, fetcher } = pushService(() => 201);
    await handle(post("/push/send", envelope("notify", { type: "meme_uploaded", memeId: "m1", creator: "Mallory" }, null)), testEnv, fetcher);
    expect((await details(await receipt(sent[0]!, device))).notification).toMatchObject({ body: "Someone shared a new climbing meme" });
  });

  it("sends an announcement on the broadcast route to devices that want system announcements", async () => {
    const device = await subscribe("https://fcm.googleapis.com/a");
    await subscribe("https://fcm.googleapis.com/b", { system_announcements: false });
    const { sent, fetcher } = pushService(() => 201);
    const answer = await handle(post("/push/broadcast", envelope("broadcast", { title: "Gym closed", body: "Back on Monday" })), testEnv, fetcher);
    expect(await answer.json()).toEqual({ sent: 1, failed: 0, removed: 0, skipped: 1 });
    expect((await details(await receipt(sent[0]!, device))).notification).toMatchObject({ title: "Gym closed", body: "Back on Monday", data: { url: "/" } });
  });

  it("never widens an explicit recipient list to every subscriber", async () => {
    await subscribe("https://fcm.googleapis.com/a");
    const { sent, fetcher } = pushService(() => 201);
    for (const recipients of [[], ["member-other"], null]) {
      const body = envelope("broadcast", { title: "News", body: "Members", recipients });
      await handle(post("/push/broadcast", body), testEnv, fetcher);
    }
    expect(sent).toHaveLength(0);
    const body = envelope("broadcast", { title: "News", body: "Members", recipients: ["member-dana"] });
    await handle(post("/push/broadcast", body), testEnv, fetcher);
    expect(sent).toHaveLength(1);
  });

  it("leaves the private site's device namespace and installed push format intact", async () => {
    const cardId = "app-climbing-999493699-demo-prod";
    const device = await browser("https://fcm.googleapis.com/legacy");
    const registration = envelope("push", { action: "subscribe", subscription: device.subscription, deviceId: "legacy-browser" });
    await handle(post("/push", { ...registration, cardId }), testEnv, noFetch);
    expect((await testEnv.PUSH_DEVICES.list({ prefix: "device:" })).keys).toHaveLength(1);
    const { sent, fetcher } = pushService(() => 201);
    const event = envelope("notify", { type: "meme_uploaded", memeId: "legacy" });
    await handle(post("/push/send", event), testEnv, fetcher);
    expect(sent).toHaveLength(0);
    await handle(post("/push/send", { ...event, cardId }), testEnv, fetcher);
    expect(await decrypt(sent[0]!.body, device)).toMatchObject({ data: { url: "/memes/", meme_id: "legacy" } });
  });

  it("isolates devices by site and owner", async () => {
    const endpoint = "https://fcm.googleapis.com/solo";
    await subscribe(endpoint);
    const { sent, fetcher } = pushService(() => 201);
    const other = "app-climbing-999493699-demo-prod";
    const event = envelope("notify", { type: "meme_uploaded", memeId: "m2" });
    await handle(post("/push/send", { ...event, cardId: other }), testEnv, fetcher);
    expect(sent).toEqual([]);
    const remove = envelope("push", { action: "unsubscribe", endpoint });
    for (const payload of [{ ...remove, cardId: other }, { ...remove, actor: { ...remove.actor, principalId: "other" } }]) {
      const result = await handle(post("/push", payload), testEnv, noFetch);
      expect(await result.json()).toEqual({ ok: true, removed: false });
    }
    await handle(post("/push/send", event), testEnv, fetcher);
    expect(sent.map(x => x.endpoint)).toEqual([endpoint]);
  });

  it("refuses unknown events and bad subscriptions", async () => {
    const send = await handle(post("/push/send", envelope("notify", { type: "system_announcements" })), testEnv, noFetch);
    expect(send.status).toBe(400);
    const plain = await handle(
      post("/push", envelope("push", { action: "subscribe", deviceId: "device-0123456789", subscription: { endpoint: "http://push.example.com/x", keys: { p256dh: "a", auth: "b" } } })),
      testEnv,
      noFetch,
    );
    expect(await plain.json()).toMatchObject({ ok: false });
  });
});

describe("handle", () => {
  it("takes only POSTs with a kitshn envelope", async () => {
    const kv = (env as unknown as Env).PUSH_DEVICES;
    expect((await handle(new Request("https://x/get-meta"), { PUSH_DEVICES: kv }, noFetch)).status).toBe(405);
    expect((await handle(post("/get-meta", { url: "https://photos.app.goo.gl/x" }), { PUSH_DEVICES: kv }, noFetch)).status).toBe(400);
    expect((await handle(post("/nope", envelope("x", {})), { PUSH_DEVICES: kv }, noFetch)).status).toBe(404);
  });

  it("returns complete metadata JSON within the 2048-character hook reply limit", async () => {
    const kv = (env as unknown as Env).PUSH_DEVICES;
    const request = post("/get-meta", envelope("meta", { url: "https://photos.app.goo.gl/a" }));
    const response = await handle(request, { PUSH_DEVICES: kv }, async () =>
      new Response(`<title>Day out</title><meta property="og:description" content="${"fun".repeat(1000)}">`));
    const text = await response.text();
    expect(text.length).toBeLessThanOrEqual(2048);
    expect(JSON.parse(text)).toMatchObject({ ok: true, meta: { title: "Day out", description: "fun".repeat(1000).slice(0, 200) } });
  });

  it("answers /get-meta refusals in the body, so a sync hook passes the reason on", async () => {
    const kv = (env as unknown as Env).PUSH_DEVICES;
    const answer = await handle(post("/get-meta", envelope("meta", { url: "https://10.0.0.1/" })), { PUSH_DEVICES: kv }, noFetch);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: false, status: 400, error: "A private, loopback or link-local address is not fetched." });
  });
});
