import { useState } from "react";
import { isInstalled, installSteps, useInstallPrompt } from "../install";
import { mayAdd, mayAdminister } from "../model/access";
import { Link } from "../router";
import { clearPreferences, useMe } from "../site";
import { ask, Dialog } from "../ui/dialog";
import { useLeave } from "../ui/overlay";
import { toast, toastProblem } from "../ui/toast";
import { NotificationSettings } from "./notification-settings";
import { signIn } from "./sign-in";
import { signOut } from "./sign-out";

export function ProfileMenu() {
  const { data: me, loading } = useMe();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"install" | "notifications" | null>(null);
  const menu = useLeave<HTMLDivElement>(() => setOpen(false), open);
  if (loading && !me) return <span className="profile" />;
  if (!me?.signedIn) return <button className="profile profile-button" onClick={() => signIn()}>Sign in</button>;

  const name = me.name ?? "Member";
  const choose = (work: () => void) => () => (setOpen(false), work());
  return (
    <div className="profile" ref={menu}>
      <button className="profile-button" aria-expanded={open} aria-label={`Menu of ${name}`} onClick={() => setOpen(!open)}>
        <span className="initial" aria-hidden>{[...name][0]?.toUpperCase()}</span>
        <span className="profile-name">{name.split(/[\s@]/)[0]}</span>
        <span className="arrow" aria-hidden>▼</span>
      </button>
      {open && (
        <div className="menu">
          <strong>{name}</strong>
          <hr />
          {!isInstalled() && <button onClick={choose(() => setDialog("install"))}>📱 Install App</button>}
          {mayAdminister(me) && <Link href="/admin" onClick={() => setOpen(false)}>🛠️ Admin Panel</Link>}
          <a href="https://photos.google.com/albums" target="_blank" rel="noopener">📷 Google Photos</a>
          {mayAdd(me) && <button onClick={choose(() => setDialog("notifications"))}>🔔 Notification Settings</button>}
          {mayAdd(me) && <button onClick={choose(askToClear)}>🗑️ Clear Preferences</button>}
          <hr />
          <button className="danger" onClick={choose(() => void signOut().catch(toastProblem))}>🚪 Logout</button>
        </div>
      )}
      {dialog === "install" && <InstallDialog onClose={() => setDialog(null)} />}
      {dialog === "notifications" && <NotificationSettings onClose={() => setDialog(null)} />}
    </div>
  );
}

async function askToClear() {
  const text = "Your saved preferences, such as the order of the crew, go back to what everybody sees.";
  if (!(await ask({ title: "Clear Preferences", text, yes: "Clear", danger: true }))) return;
  try {
    await clearPreferences();
    toast("Preferences cleared", { tone: "success" });
  } catch (error) {
    toastProblem(error);
  }
}

function InstallDialog({ onClose }: { onClose: () => void }) {
  const offer = useInstallPrompt();
  return (
    <Dialog title="🧗‍♂️ Install Climbing App" className="small" onClose={onClose}>
      <ul className="ticks">
        <li>Instant climbing updates</li>
        <li>Works offline</li>
        <li>App-like experience</li>
        <li>No browser tabs needed</li>
      </ul>
      {offer ? (
        <button className="button primary wide" onClick={() => (void offer.prompt(), onClose())}>Install</button>
      ) : (
        <ol>{installSteps().map((step) => <li key={step}>{step}</li>)}</ol>
      )}
    </Dialog>
  );
}
