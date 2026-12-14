import kitshn from "/_kitshn/sdk.js";
import { join, returnPath, showRequests } from "./shim/access.js";

const page = location.pathname.replace(/\/$/, "");
const path = (value) => returnPath(value, location.origin);
const params = new URLSearchParams(location.search);
const next = path(params.get("next"));
const key = "demo_return";
const pending = "demo_request_pending";
const member = user => user.signedIn && user.principalId && (user.canUse || user.canControl);

if (page === "/auth/logout") {
  try {
    for (const name of ["auth_user_cache_v1", "hadNotificationSubscription", "lastNotificationSubscription",
      "notificationHealthStats", "lastResubscribePromptTime"]) localStorage.removeItem(name);
    for (const name of Object.keys(localStorage)) if (name.startsWith("demo_push_devices_")) localStorage.removeItem(name);
    for (const name of [key, pending, "pending_action_v1"]) sessionStorage.removeItem(name);
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await Promise.allSettled([
        subscription.unsubscribe(),
        kitshn.hook("push", { action: "unsubscribe", endpoint: subscription.endpoint }),
      ]);
    }
  } finally {
    kitshn.logout();
  }
} else if (page === "/auth/return") {
  const target = path(sessionStorage.getItem(key));
  try {
    const me = await kitshn.me();
    sessionStorage.removeItem(key);
    if (member(me)) {
      sessionStorage.removeItem(pending);
      location.replace(target);
    } else location.replace("/auth/login?retry=1&next=" + encodeURIComponent(target));
  } catch {
    document.querySelector("main p").textContent = "Could not check your login. Refresh to try again.";
  }
} else if (page === "/auth/login" || page === "/join") {
  const status = document.querySelector("[role=status]");
  const form = document.querySelector("form");
  const change = document.querySelector("#change-email");
  document.querySelector("#back").href = next;
  document.querySelector("#sign-in").onclick = () => {
    sessionStorage.setItem(key, next);
    kitshn.login("/auth/return");
  };
  function requested() {
    form.hidden = true;
    change.hidden = false;
    status.textContent = "Request sent. Wait for the owner to confirm approval before you sign in. This page cannot check the decision.";
  }
  change.onclick = () => {
    change.hidden = true;
    form.hidden = false;
    form.elements.email.focus();
  };
  if (sessionStorage.getItem(pending)) requested();
  const signOut = document.querySelector("#sign-out");
  if (params.has("retry")) {
    signOut.hidden = false;
    status.textContent = "This session has no member access. Sign out, then sign in with an approved email.";
  } else {
    kitshn.me().then(user => { signOut.hidden = !user.signedIn; }).catch(() => { signOut.hidden = false; });
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    if (Date.now() - Number(sessionStorage.getItem(pending)) < 60_000) {
      status.textContent = "Wait a minute before you send another request.";
      return;
    }
    button.disabled = true;
    status.textContent = "Sending request…";
    try {
      await join(kitshn, form.elements.email.value);
      sessionStorage.setItem(pending, String(Date.now()));
      form.reset();
      requested();
    } catch (error) {
      status.textContent = error.code === "full" ? "The request inbox is full. Contact the owner."
        : error.status === 429 ? "Too many requests. Try again later." : "Could not send your request. Check the email and try again.";
    } finally {
      button.disabled = false;
    }
  };
} else {
  const current = path(location.pathname + location.search + location.hash);
  const banner = document.querySelector(".demo-banner");
  const link = banner?.querySelector("a");
  if (link) link.href = "/join?next=" + encodeURIComponent(current);
  const { me } = await window.__demoApi;
  const user = await me();
  if (member(user)) {
    sessionStorage.removeItem(pending);
    if (banner) banner.textContent = "Club demo · Sample entries are read-only. Share test data only.";
    if (user.canControl && document.querySelector("#requests")) await showRequests(kitshn, document.querySelector("#requests"));
  } else if (link && user.signedIn) {
    banner.firstElementChild.textContent = "This session has no member access.";
    link.textContent = "Sign out";
    link.href = "/auth/logout";
  } else if (link && sessionStorage.getItem(pending)) {
    banner.firstElementChild.textContent = "Request sent · Wait for owner approval";
    link.textContent = "Approved? Sign in";
  }
}
