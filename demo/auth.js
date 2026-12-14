// The public site identifies only approved members. Wait for a live check before replaying a blocked action.
AuthManager.prototype.loadCachedUser = function() {};
AuthManager.prototype.addLoginButton = function(slot) {
    const button = document.createElement("a");
    button.className = "login-btn auth-element";
    button.href = "/auth/login?next=" + encodeURIComponent(location.pathname + location.search + location.hash);
    button.textContent = "Sign in";
    slot.appendChild(button);
};
const replay = AuthManager.prototype.replayPendingAction;
AuthManager.prototype.replayPendingAction = function() {
    if (!this.isAuthenticated) return;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => replay.call(this), { once: true });
    else setTimeout(() => replay.call(this), 0);
};
const profile = AuthManager.prototype.createUserProfileDropdown;
AuthManager.prototype.createUserProfileDropdown = function() {
    const menu = profile.call(this);
    menu.querySelector(".manage-tokens-btn")?.remove();
    return menu;
};
