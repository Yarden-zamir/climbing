/** Installing the app on a phone or computer. Chrome offers a button; the other browsers have a place in their menu. */
import { isAppleMobile } from "./device";
import { signal } from "./signal";

type InstallPrompt = Event & { prompt(): Promise<unknown> };
const offered = signal<InstallPrompt | null>(null);
export const useInstallPrompt = offered.use;

addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offered.set(event as InstallPrompt);
});
addEventListener("appinstalled", () => offered.set(null));

export const isInstalled = () => matchMedia("(display-mode: standalone)").matches;

export function installSteps(): string[] {
  if (isAppleMobile())
    return ["Tap the Share button.", "Scroll down and tap “Add to Home Screen”.", "Tap “Add”."];
  if (/Android/.test(navigator.userAgent))
    return ["Tap the menu button (⋮) of the browser.", "Tap “Add to Home screen”.", "Tap “Add”."];
  return ["Look for an install icon in the address bar.", "Or look for “Install” in the menu of the browser."];
}
