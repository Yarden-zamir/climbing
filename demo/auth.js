// Adapt the club's auth controls before it constructs AuthManager.
AuthManager.prototype.addLoginButton = function(slot) {
    const button = document.createElement("a");
    button.className = "login-btn auth-element";
    button.href = "/auth/login?next=" + encodeURIComponent(location.pathname + location.search + location.hash);
    button.textContent = "Sign in";
    slot.appendChild(button);
};
const requireAuth = AuthManager.prototype.requireAuth;
AuthManager.prototype.requireAuth = function(pending) {
    if (this.currentUser?.role === "pending") {
        window.showToast("Your account needs approval before you can make changes.", { type: "info" });
        return false;
    }
    return requireAuth.call(this, pending);
};
const replay = AuthManager.prototype.replayPendingAction;
AuthManager.prototype.replayPendingAction = function() {
    if (this.currentUser?.role === "pending") return;
    // The page registers its listeners at DOMContentLoaded.
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => replay.call(this), { once: true });
    else setTimeout(() => replay.call(this), 0);
};
AuthManager.prototype.updatePendingNotification = function() {}; // The banner stays visible while the owner reviews the request.
const profile = AuthManager.prototype.createUserProfileDropdown;
AuthManager.prototype.createUserProfileDropdown = function() {
    const menu = profile.call(this);
    menu.querySelector(".manage-tokens-btn")?.remove();
    if (this.currentUser?.role === "pending") menu.querySelector(".notification-management-btn")?.remove();
    return menu;
};
