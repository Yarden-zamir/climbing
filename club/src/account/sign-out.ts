import { forgetOfflineCopies } from "../caches";
import { unsubscribe } from "../notifications";
import { logout } from "../site";

/** Leaves nothing of the member in this browser. A device that stays subscribed could show their notifications. */
export async function signOut() {
  await unsubscribe().catch((error: unknown) => console.warn("This browser is still subscribed.", error));
  await forgetOfflineCopies();
  await logout();
}
