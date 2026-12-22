// The Worker of the club. It does only what an Active Site cannot: fetch a Google Photos page (`/get-meta`) and send Web
// Push with its own VAPID keys (`/push*`). Its only callers are sites of the club: each route is a hook of the site
// (club/site.recipe.ts), which kitshn calls with the Worker card's own Access token and the `kitshn` envelope.
import { fetchMeta, type Fetcher } from "./meta.ts";
import {
  announcementOf,
  deleteDevice,
  EVENT_TYPES,
  fanOut,
  notificationOf,
  readDevice,
  readNotice,
  saveDevice,
  vapidKeys,
  type Preferences,
  type SiteEvent,
} from "./push.ts";

export interface Env {
  readonly PUSH_DEVICES: KVNamespace;
  /** A key of the Worker card (`secrets: true`): the base64 of a PKCS8 PEM file, as the Compose app takes it. */
  readonly VAPID_PRIVATE_KEY_B64?: string;
  readonly VAPID_SUBJECT?: string;
}

/** The body that kitshn sends to a hook target (`hookBody` of kitshn: envelope `kitshn`). */
export interface Envelope {
  readonly actor: { readonly principalId: string | null; readonly name: string | null; readonly kind: string };
  readonly cardId: string;
  readonly hook: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

const DEFAULT_SUBJECT = "mailto:climbing@yarden-zamir.com";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fail = (status: number, error: string) => json({ error }, status);
// A sync hook hands the page the answer of a 2xx only, so a sync route says why it refused in the body.
const refuse = (error: string) => json({ ok: false, error });

// Kitshn returns the first 2,048 UTF-16 code units of a hook response. Never return partial JSON or links.
const HOOK_REPLY_LIMIT = 2048;
const hookReply = (answer: unknown) => JSON.stringify(answer).length <= HOOK_REPLY_LIMIT
  ? json(answer)
  : refuse("The answer is too long to pass on. Try a shorter title or link.");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.length <= max ? value : null;

export function parseEnvelope(body: unknown): Envelope | null {
  if (!isRecord(body) || !isRecord(body["actor"]) || !isRecord(body["payload"])) return null;
  const actor = body["actor"];
  const principalId = actor["principalId"];
  const name = actor["name"];
  if (typeof body["cardId"] !== "string" || typeof body["hook"] !== "string" || typeof actor["kind"] !== "string")
    return null;
  if ((principalId !== null && typeof principalId !== "string") || (name !== null && typeof name !== "string"))
    return null;
  return {
    actor: { principalId, name, kind: actor["kind"] },
    cardId: body["cardId"],
    hook: body["hook"],
    payload: body["payload"],
  };
}

/** The preferences of a subscribe call; a type that the call leaves out is on, as wants_notification. */
export function preferencesOf(value: unknown): Preferences | null {
  if (value === undefined) return Object.fromEntries(EVENT_TYPES.map((type) => [type, true])) as Preferences;
  if (!isRecord(value)) return null;
  const out: Record<string, boolean> = {};
  for (const type of EVENT_TYPES) {
    const each = value[type] ?? true;
    if (typeof each !== "boolean") return null;
    out[type] = each;
  }
  return out as Preferences;
}

/** A site event with bounded fields, or null. A page sends it after it adds a row. */
export function siteEventOf(payload: Readonly<Record<string, unknown>>): SiteEvent | null {
  switch (payload["type"]) {
    case "album_created": {
      const title = text(payload["title"], 300);
      const url = text(payload["url"], 500);
      const imageUrl = text(payload["imageUrl"] ?? "", 2000);
      const crew = payload["crew"] ?? [];
      if (title === null || url === null || imageUrl === null || !Array.isArray(crew) || crew.length > 50) return null;
      const names = crew.map((each) => text(each, 100));
      if (names.some((each) => each === null)) return null;
      return { type: "album_created", title, url, imageUrl, crew: names as string[] };
    }
    case "crew_member_added": {
      const name = text(payload["name"], 100);
      const imageUrl = text(payload["imageUrl"] ?? "", 2000);
      return name === null || name === "" || imageUrl === null ? null : { type: "crew_member_added", name, imageUrl };
    }
    case "meme_uploaded": {
      const memeId = text(payload["memeId"], 100);
      return memeId === null ? null : { type: "meme_uploaded", memeId };
    }
    default:
      return null;
  }
}

function subscriptionOf(value: unknown) {
  if (!isRecord(value) || !isRecord(value["keys"])) return null;
  const endpoint = text(value["endpoint"], 2000);
  const p256dh = text(value["keys"]["p256dh"], 200);
  const auth = text(value["keys"]["auth"], 100);
  if (endpoint === null || p256dh === null || auth === null || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  const host = url.hostname;
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (host !== "fcm.googleapis.com" && host !== "updates.push.services.mozilla.com" &&
      host !== "web.push.apple.com" && !host.endsWith(".notify.windows.com")) return null;
  const expirationTime = typeof value["expirationTime"] === "number" ? value["expirationTime"] : null;
  return { endpoint, expirationTime, keys: { p256dh, auth } };
}

async function pushRoute(envelope: Envelope, env: Env): Promise<Response> {
  const { payload } = envelope;
  switch (payload["action"]) {
    case "details": {
      const endpoint = text(payload["endpoint"], 2000);
      const id = text(payload["id"], 36);
      const principal = envelope.actor.principalId;
      if (!principal || !endpoint || id?.length !== 36 || envelope.hook !== "push") return refuse("Invalid receipt.");
      const notification = await readNotice(env.PUSH_DEVICES, envelope.cardId, principal, endpoint, id);
      if (!notification) return refuse("Notification unavailable.");
      return hookReply({ ok: true, notification });
    }
    case "key": {
      if (env.VAPID_PRIVATE_KEY_B64 === undefined) return refuse("Push notifications are not configured.");
      const vapid = await vapidKeys(env.VAPID_PRIVATE_KEY_B64, env.VAPID_SUBJECT ?? DEFAULT_SUBJECT);
      return json({ ok: true, publicKey: vapid.publicKey });
    }
    case "subscribe": {
      const subscription = subscriptionOf(payload["subscription"]);
      const deviceId = text(payload["deviceId"], 200);
      const preferences = preferencesOf(payload["preferences"]);
      if (subscription === null || deviceId === null || deviceId.length < 10 || preferences === null)
        return refuse("A subscription, a device id and valid preferences are required.");
      const current = await readDevice(env.PUSH_DEVICES, envelope.cardId, subscription.endpoint);
      if (current && current.principalId !== envelope.actor.principalId) return refuse("This device belongs to another member.");
      await saveDevice(env.PUSH_DEVICES, envelope.cardId, {
        subscription,
        deviceId,
        preferences,
        principalId: envelope.actor.principalId,
        createdAt: new Date().toISOString(),
      });
      return json({ ok: true, subscribed: true, preferences });
    }
    case "status": {
      const endpoint = text(payload["endpoint"], 2000);
      if (endpoint === null) return refuse("An endpoint is required.");
      const device = await readDevice(env.PUSH_DEVICES, envelope.cardId, endpoint);
      if (!device || device.principalId !== envelope.actor.principalId) return json({ ok: true, subscribed: false });
      return json({ ok: true, subscribed: true, preferences: device.preferences });
    }
    case "unsubscribe": {
      const endpoint = text(payload["endpoint"], 2000);
      if (endpoint === null) return refuse("An endpoint is required.");
      const device = await readDevice(env.PUSH_DEVICES, envelope.cardId, endpoint);
      if (!device || device.principalId !== envelope.actor.principalId) return json({ ok: true, removed: false });
      return json({ ok: true, removed: await deleteDevice(env.PUSH_DEVICES, envelope.cardId, endpoint) });
    }
    default:
      return refuse("action is key, subscribe, status, details or unsubscribe.");
  }
}

async function sendRoute(envelope: Envelope, env: Env, fetcher: Fetcher, broadcast: boolean): Promise<Response> {
  if (env.VAPID_PRIVATE_KEY_B64 === undefined) return fail(503, "Push notifications are not configured.");
  const vapid = await vapidKeys(env.VAPID_PRIVATE_KEY_B64, env.VAPID_SUBJECT ?? DEFAULT_SUBJECT);
  if (broadcast) {
    const title = text(envelope.payload["title"], 200);
    const body = text(envelope.payload["body"], 1000);
    if (title === null || title === "" || body === null) return fail(400, "A title and a body are required.");
    const recipients = envelope.payload["recipients"];
    if (recipients !== undefined && (!Array.isArray(recipients) || !recipients.length || recipients.some(id => !text(id, 256))))
      return fail(400, "Invalid recipients.");
    return json(await fanOut(env.PUSH_DEVICES, envelope.cardId, vapid, "system_announcements", announcementOf(title, body), fetcher, recipients));
  }
  const event = siteEventOf(envelope.payload);
  if (event === null) return fail(400, "The payload is no known site event.");
  // The creator comes from kitshn's envelope, never from the page.
  const { type, notification } = notificationOf(event, envelope.actor.name ?? "Someone");
  return json(await fanOut(env.PUSH_DEVICES, envelope.cardId, vapid, type, notification, fetcher));
}

export async function handle(request: Request, env: Env, fetcher: Fetcher): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== "POST") return fail(405, "Each route takes a POST from a hook of the club site.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, "The body is not JSON.");
  }
  const envelope = parseEnvelope(body);
  if (envelope === null) return fail(400, "The body is not a kitshn hook envelope.");
  switch (pathname) {
    case "/get-meta": {
      const url = text(envelope.payload["url"], 2000);
      if (url === null) return refuse("A url is required.");
      const result = await fetchMeta(url, fetcher);
      if (!result.ok || JSON.stringify(result).length <= HOOK_REPLY_LIMIT) return json(result);
      // Keep complete links. The page already has the original URL.
      const { title, description, imageUrl, date, dateIso } = result.meta;
      return hookReply({ ok: true, meta: { title: title.slice(0, 300), description: description.slice(0, 200), imageUrl, date, dateIso } });
    }
    case "/push":
      return pushRoute(envelope, env);
    case "/push/send":
      return sendRoute(envelope, env, fetcher, false);
    case "/push/broadcast":
      return sendRoute(envelope, env, fetcher, true);
    default:
      return fail(404, "No such route.");
  }
}

export default {
  fetch: (request, env) => handle(request, env, (input, init) => fetch(input, init)),
} satisfies ExportedHandler<Env>;
