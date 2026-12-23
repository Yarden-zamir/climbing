/**
 * A push message carries only a random number. The worker asks the site for the text, which it gives to somebody who is
 * a member at that moment, so an ended membership ends the notifications as well.
 */
import { isFormOpen } from "../src/open-form";

type Shown = NotificationOptions & { title: string };

export async function receive(self: ServiceWorkerGlobalScope, event: PushEvent) {
  try {
    const { id } = event.data?.json() as { id: string };
    const subscription = await self.registration.pushManager.getSubscription();
    if (!subscription) return;
    const response = await fetch("/_kitshn/hook/push", {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", "x-kitshn-requested": "1" },
      body: JSON.stringify({ action: "details", id, endpoint: subscription.endpoint }),
    });
    if (!response.ok) return;
    const answer = JSON.parse(((await response.json()) as { body: string }).body) as { ok: boolean; notification?: Shown };
    if (answer.notification?.tag === id) await self.registration.showNotification(answer.notification.title, answer.notification);
  } catch (error) {
    // Signed out or offline: there is no text to show.
    console.warn("The notification has no text.", error);
  }
}

export async function openNotification(self: ServiceWorkerGlobalScope, event: NotificationEvent) {
  event.notification.close();
  const { origin } = self.location;
  const target = new URL((event.notification.data as { url?: string } | null)?.url ?? "/", origin);
  if (target.origin !== origin) return;
  const [window] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // To show the page, the window loads again, and a form in it would lose its text.
  if (!window || (await isFormOpen())) return void (await self.clients.openWindow(target.href));
  await window.focus();
  await window.navigate(target.href);
}
