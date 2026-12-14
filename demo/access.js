import kitshn from "/_kitshn/sdk.js";
import { join, returnPath, showRequests } from "./shim/access.js";

const page = location.pathname.replace(/\/$/, "");
const path = (value) => returnPath(value, location.origin);
const next = path(new URLSearchParams(location.search).get("next"));
const key = "demo_return";
const pending = "demo_request_pending";

if (page === "/auth/logout") {
  localStorage.removeItem("auth_user_cache_v1");
  for (const name of Object.keys(localStorage)) if (name.startsWith("demo_push_devices_")) localStorage.removeItem(name);
  sessionStorage.removeItem(key);
  sessionStorage.removeItem(pending);
  sessionStorage.removeItem("pending_action_v1");
  // A signed-out device must not keep receiving member notifications.
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
      await kitshn.hook("push", { action: "unsubscribe", endpoint: subscription.endpoint }).catch(() => {});
    }
  } finally {
    kitshn.logout();
  }
} else if (page === "/auth/return") {
  const target = path(sessionStorage.getItem(key));
  sessionStorage.removeItem(key);
  try {
    const me = await kitshn.me();
    if (me.signedIn && me.principalId) location.replace(target);
    else location.replace("/auth/login?retry=1&next=" + encodeURIComponent(target));
  } catch {
    document.querySelector("main p").textContent = "Could not check your login. Refresh to try again.";
    sessionStorage.setItem(key, target);
  }
} else if (page === "/auth/login" || page === "/join") {
  const status = document.querySelector("[role=status]");
  const form = document.querySelector("form");
  document.querySelector("#back").href = next;
  document.querySelector("#sign-in").onclick = () => {
    sessionStorage.setItem(key, next);
    kitshn.login("/auth/return");
  };
  if (sessionStorage.getItem(pending)) status.textContent = "Request sent. Sign in after the owner approves your email.";
  if (new URLSearchParams(location.search).has("retry")) status.textContent = "Sign-in did not finish. Use an approved email or request access below.";
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    status.textContent = "Sending request…";
    try {
      await join(kitshn, form.elements.email.value);
      sessionStorage.setItem(pending, "1");
      form.hidden = true;
      status.textContent = "Request sent. Sign in after the owner approves your email.";
    } catch {
      button.disabled = false;
      status.textContent = "Could not send your request. Try again.";
    }
  };
} else {
  const current = path(location.pathname + location.search + location.hash);
  const banner = document.querySelector(".demo-banner");
  const link = banner?.querySelector("a");
  if (link) link.href = "/join?next=" + encodeURIComponent(current);
  const { me } = await window.__demoApi;
  const user = await me();
  if (user.signedIn && (user.canUse || user.canControl)) {
    sessionStorage.removeItem(pending);
    if (banner) banner.textContent = "Club demo · Sample entries are read-only. Share test data only.";
    if (user.canControl && document.querySelector("#requests")) await showRequests(kitshn, document.querySelector("#requests"));
  } else if (user.signedIn || sessionStorage.getItem(pending)) {
    if (banner) banner.firstElementChild.textContent = "Pending approval · Browse the sample crew";
    if (link) {
      link.textContent = user.signedIn ? "Check access" : "Sign in";
      if (user.signedIn) link.onclick = event => {
        event.preventDefault();
        location.reload();
      };
    }
  }
}
