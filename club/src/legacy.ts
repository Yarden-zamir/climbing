/**
 * What the old app left in a browser. Its service worker and caches go when sw/sw.ts takes over; this removes the
 * copies of the old login and the flags of features that are gone. Remove this file when nobody has the old app any more.
 */
const OLD_KEYS = [
  "auth_user_cache_v1",
  "hadNotificationSubscription",
  "lastNotificationSubscription",
  "notificationHealthStats",
  "lastResubscribePromptTime",
  "pwa-prompt-dismissed",
];
const OLD_PREFIXES = ["pending_notification_shown_"];

export function forgetOldApp() {
  for (const key of Object.keys(localStorage))
    if (OLD_KEYS.includes(key) || OLD_PREFIXES.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
  sessionStorage.removeItem("pending_action_v1");
}
