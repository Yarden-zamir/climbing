/** The notifications of this browser. The Worker keeps the devices (worker/README.md); sw/push.ts shows the messages. */
import { isAppleMobile } from "./device";
import { askDevice } from "./site";

export const TOPICS = {
  album_created: { label: "📸 New Albums", hint: "When someone adds a new climbing album" },
  crew_member_added: { label: "👥 New Crew Members", hint: "When someone joins the climbing crew" },
  meme_uploaded: { label: "😂 New Memes", hint: "When someone shares a climbing meme" },
  system_announcements: { label: "📢 System Updates", hint: "Announcements and events of the club" },
};
type Topic = keyof typeof TOPICS;
export type Topics = Record<Topic, boolean>;
export const topicNames = Object.keys(TOPICS) as Topic[];
export const ALL_TOPICS = Object.fromEntries(topicNames.map((topic) => [topic, true])) as Topics;

type Subscription = { endpoint: string; expirationTime: number | null; keys: Record<string, string> };
export type DeviceAction =
  | { action: "key" }
  | { action: "subscribe"; subscription: Subscription; deviceId: string; preferences: Topics }
  | { action: "status" | "unsubscribe"; endpoint: string };
export type DeviceAnswer<A extends DeviceAction> = A extends { action: "key" }
  ? { publicKey: string }
  : { subscribed?: boolean; preferences?: Topics };

/** Why this browser cannot show notifications, or null when it can. */
export function whyNoNotifications(): string | null {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return isAppleMobile()
      ? "On an iPhone or iPad, install the app first and open it from the Home Screen."
      : "This browser has no notifications.";
  if (Notification.permission === "denied") return "Notifications are blocked. Allow them in the settings of the browser.";
  return null;
}

const currentSubscription = async () => (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();

/** What this browser is subscribed to, or null. */
export async function readTopics(): Promise<Topics | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const { subscribed, preferences } = await askDevice({ action: "status", endpoint: subscription.endpoint });
  return subscribed ? (preferences ?? ALL_TOPICS) : null;
}

export async function subscribe(topics: Topics): Promise<void> {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("The browser did not allow notifications.");
  const { publicKey } = await askDevice({ action: "key" });
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  // The one of the old app has the key of the old server. Another can belong to a member who used this browser before.
  // Neither works for this member, and a new one ends the messages of the other to this browser.
  if (subscription && !(sameKey(subscription.options.applicationServerKey, publicKey) && (await readTopics()))) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const { keys = {} } = subscription.toJSON();
  const { endpoint, expirationTime } = subscription;
  await askDevice({
    action: "subscribe",
    subscription: { endpoint, expirationTime, keys },
    deviceId: deviceId(),
    preferences: topics,
  });
}

export async function unsubscribe(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await askDevice({ action: "unsubscribe", endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

function sameKey(key: ArrayBuffer | null, publicKey: string): boolean {
  if (!key) return false;
  const text = btoa(String.fromCharCode(...new Uint8Array(key)));
  return text.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") === publicKey;
}

/** The Worker tells the devices of a member apart by this. The old app used the same key. */
function deviceId(): string {
  const id = localStorage.getItem("climbing_device_id") ?? `device_${crypto.randomUUID()}`;
  localStorage.setItem("climbing_device_id", id);
  return id;
}
