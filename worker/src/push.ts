// A port of the device subscriptions and the fan-out of routes/notifications.py. A device is one browser push
// subscription in the KV namespace PUSH_DEVICES; a fan-out sends one event to every device that wants its type.
import { buildPushPayload, type PushSubscription } from "@block65/webcrypto-web-push";
import type { Fetcher } from "./meta.ts";

/** The preference keys of NotificationPreferences in routes/notifications.py. */
export const EVENT_TYPES = ["album_created", "crew_member_added", "meme_uploaded", "system_announcements"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type Preferences = Readonly<Record<EventType, boolean>>;

export interface Device {
  readonly subscription: PushSubscription;
  readonly deviceId: string;
  readonly preferences: Preferences;
  /** The kitshn principal who subscribed it, or null for an anonymous visitor. */
  readonly principalId: string | null;
  readonly createdAt: string;
}

/** An event that a site page reports. The Worker writes the text of the notification itself. */
export type SiteEvent =
  | { readonly type: "album_created"; readonly title: string; readonly url: string; readonly crew: readonly string[]; readonly imageUrl: string }
  | { readonly type: "crew_member_added"; readonly name: string; readonly imageUrl: string }
  | { readonly type: "meme_uploaded"; readonly memeId: string };

export type Notification = {
  readonly title: string;
  readonly body: string;
  readonly icon: string;
  readonly badge: string;
  readonly tag: string;
  readonly requireInteraction: false;
  readonly data: Readonly<Record<string, string>>;
};

// Keep the subscriptions of the first private site in place. Every other site gets its own namespace. The value is the
// id of an existing card, so it stays as it is.
const PRIVATE_SITE = "app-climbing-999493699-demo-prod";
const devicePrefix = (cardId: string) =>
  cardId === PRIVATE_SITE ? "device:" : `site:${encodeURIComponent(cardId)}:device:`;
const ICON = "/static/favicon/android-chrome-192x192.png";
const BADGE = "/static/favicon/favicon-32x32.png";
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A Google Photos image at `size` pixels, as sized_google_image_url in main.py; any other URL stays. */
export function sizedImage(url: string, size: number): string {
  if (!url.includes("googleusercontent.com")) return url;
  const at = url.indexOf("=");
  return `${at === -1 ? url : url.slice(0, at)}=s${size}-rw`;
}

/** The notification of an event, as create_notification_payload in routes/notifications.py. */
export function notificationOf(event: SiteEvent, creator: string): { type: EventType; notification: Notification } {
  switch (event.type) {
    case "album_created": {
      const shown = event.crew.slice(0, 3);
      const rest = event.crew.length - shown.length;
      const crew = shown.length === 0 ? "" : ` with ${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
      return {
        type: "album_created",
        notification: {
          title: cut(`🧗‍♂️ New Album: ${event.title || "New Album"}`, 120),
          body: cut(`${creator} added an album${crew}`, 240),
          icon: event.imageUrl === "" ? ICON : sizedImage(event.imageUrl, 256),
          badge: BADGE,
          tag: cut(`album_created:${event.url}`, 200),
          requireInteraction: false,
          data: { url: `/albums?album=${encodeURIComponent(event.url)}` },
        },
      };
    }
    case "crew_member_added":
      return {
        type: "crew_member_added",
        notification: {
          title: cut(`👋 ${event.name} Has joined the crew!`, 120),
          body: cut(`Welcome ${event.name} to the climbing crew!`, 240),
          icon: event.imageUrl || ICON,
          badge: BADGE,
          tag: cut(`crew_added:${event.name}`, 200),
          requireInteraction: false,
          data: { url: "/crew/", crew_member: cut(event.name, 100) },
        },
      };
    case "meme_uploaded":
      return {
        type: "meme_uploaded",
        notification: {
          title: "😂 New Meme Alert!",
          body: cut(`${creator} shared a new climbing meme`, 240),
          icon: ICON,
          badge: BADGE,
          tag: cut(`meme_uploaded:${event.memeId}`, 200),
          requireInteraction: false,
          data: { url: "/memes/", meme_id: cut(event.memeId, 100) },
        },
      };
  }
}

/** The announcement of an admin (`broadcast` hook, `control` on the site). */
export function announcementOf(title: string, body: string): Notification {
  return {
    title: cut(title, 120),
    body: cut(body, 240),
    icon: ICON,
    badge: BADGE,
    tag: `system:${Date.now()}`,
    requireInteraction: false,
    data: { url: "/" },
  };
}

const base64ToBytes = (text: string) => Uint8Array.from(atob(text.replace(/\s/g, "")), (c) => c.charCodeAt(0));
const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const fromBase64Url = (text: string) =>
  base64ToBytes(text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4));

/**
 * The VAPID keys of the format that config.py takes: VAPID_PRIVATE_KEY_B64 is the base64 of a PKCS8 PEM file
 * (scripts/generate_vapid_keys.py). The public key comes from the private one, so the two can never disagree.
 */
/** The keys of `VapidKeys`, all present. */
export interface Vapid {
  readonly subject: string;
  readonly publicKey: string;
  readonly privateKey: string;
}

export async function vapidKeys(privateKeyB64: string, subject: string): Promise<Vapid> {
  const pem = new TextDecoder().decode(base64ToBytes(privateKeyB64));
  const begin = "-----BEGIN PRIVATE KEY-----";
  const end = "-----END PRIVATE KEY-----";
  const from = pem.indexOf(begin);
  const to = pem.indexOf(end);
  if (from === -1 || to === -1) throw new Error("VAPID_PRIVATE_KEY_B64 is not the base64 of a PKCS8 PEM key.");
  const der = base64ToBytes(pem.slice(from + begin.length, to));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const jwk = (await crypto.subtle.exportKey("jwk", key)) as JsonWebKey;
  if (jwk.d === undefined || jwk.x === undefined || jwk.y === undefined) throw new Error("The VAPID key has no P-256 point.");
  const raw = new Uint8Array([4, ...fromBase64Url(jwk.x), ...fromBase64Url(jwk.y)]);
  return { subject, publicKey: base64Url(raw), privateKey: jwk.d };
}

async function deviceKey(cardId: string, endpoint: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return devicePrefix(cardId) + [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveDevice(kv: KVNamespace, cardId: string, device: Device): Promise<void> {
  await kv.put(await deviceKey(cardId, device.subscription.endpoint), JSON.stringify(device));
}

export async function deleteDevice(kv: KVNamespace, cardId: string, endpoint: string): Promise<boolean> {
  const key = await deviceKey(cardId, endpoint);
  if ((await kv.get(key)) === null) return false;
  await kv.delete(key);
  return true;
}

export async function readDevice(kv: KVNamespace, cardId: string, endpoint: string): Promise<Device | null> {
  return kv.get<Device>(await deviceKey(cardId, endpoint), "json");
}

async function allDevices(kv: KVNamespace, cardId: string): Promise<{ key: string; device: Device }[]> {
  const out: { key: string; device: Device }[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix: devicePrefix(cardId), ...(cursor === undefined ? {} : { cursor }) });
    for (const { name } of page.keys) {
      const device = await kv.get<Device>(name, "json");
      if (device !== null) out.push({ key: name, device });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
  return out;
}

export interface FanOut {
  readonly sent: number;
  readonly failed: number;
  /** Devices whose push service answered 404 or 410: the subscription is gone, so the device is deleted. */
  readonly removed: number;
  readonly skipped: number;
}

const TTL = 24 * 60 * 60;
const noticeKey = (cardId: string, id: string) => `site:${encodeURIComponent(cardId)}:notice:${id}`;
interface Notice {
  readonly expires: number;
  readonly type: EventType;
  readonly recipients: readonly string[];
  readonly notification: Notification;
}

// The use-only hook checks live membership. Also bind the receipt to the site, subscriber and current opt-in.
export async function readNotice(kv: KVNamespace, cardId: string, principal: string, endpoint: string, id: string) {
  const notice = await kv.get<Notice>(noticeKey(cardId, id), "json");
  if (!notice || notice.expires <= Date.now() || !notice.recipients.includes(principal)) return null;
  const device = await readDevice(kv, cardId, endpoint);
  if (device?.principalId !== principal || !device.preferences[notice.type]) return null;
  return notice.notification;
}

/** Sends one notification to every device that wants `type`, as send_push_notification_to_subscriptions. */
export async function fanOut(
  kv: KVNamespace,
  cardId: string,
  vapid: Vapid,
  type: EventType,
  notification: Notification,
  fetcher: Fetcher,
  recipients?: readonly string[],
): Promise<FanOut> {
  let sent = 0;
  let failed = 0;
  let removed = 0;
  const devices = await allDevices(kv, cardId);
  const legacy = cardId === PRIVATE_SITE;
  const targets = devices.filter(({ device }) => {
    if (!device.preferences[type]) return false;
    if (!device.principalId) return legacy && recipients === undefined;
    return recipients === undefined || recipients.includes(device.principalId);
  });
  const skipped = devices.length - targets.length;
  // The old private site still runs its original service worker. All new sites receive only a random receipt.
  const id = crypto.randomUUID();
  if (!legacy && targets.length) {
    const notice: Notice = {
      type,
      expires: Date.now() + TTL * 1000,
      recipients: [...new Set(targets.map(({ device }) => device.principalId!))],
      notification: { ...notification, icon: ICON, tag: id },
    };
    await kv.put(noticeKey(cardId, id), JSON.stringify(notice), { expirationTtl: TTL });
  }
  for (const { key, device } of targets) {
    try {
      const payload = await buildPushPayload({ data: legacy ? notification : { id }, options: { ttl: TTL, urgency: "normal" } }, device.subscription, vapid);
      const response = await fetcher(device.subscription.endpoint, { ...payload, redirect: "error" });
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410) {
        await kv.delete(key);
        removed++;
      } else if (response.ok) sent++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { sent, failed, removed, skipped };
}
