import { useEffect, useState } from "react";
import { ALL_TOPICS, readTopics, subscribe, topicNames, TOPICS, unsubscribe, whyNoNotifications, type Topics } from "../notifications";
import { Dialog } from "../ui/dialog";
import { useWork } from "../ui/form";
import { Problem } from "../ui/problem";

/** The notifications of this browser. Another device has its own settings. */
export function NotificationSettings({ onClose }: { onClose: () => void }) {
  // undefined while the Worker has not answered, null when this browser gets nothing.
  const [topics, setTopics] = useState<Topics | null>();
  const { busy, problem, run } = useWork();
  const unavailable = whyNoNotifications();
  useEffect(() => {
    if (!unavailable) void run(async () => setTopics(await readTopics()));
  }, []);
  const save = (next: Topics | null) =>
    run(async () => {
      await (next ? subscribe(next) : unsubscribe());
      setTopics(next);
    });
  return (
    <Dialog title="🔔 Notification Settings" className="small" onClose={onClose}>
      {unavailable && <p>{unavailable}</p>}
      {!unavailable && topics === undefined && !problem && <p>Loading…</p>}
      {topics !== undefined && (
        <Switch label="Notifications on this device" on={topics !== null} busy={busy} onChange={(on) => save(on ? ALL_TOPICS : null)} />
      )}
      {topics && (
        <>
          <hr />
          {topicNames.map((topic) => (
            <Switch key={topic} {...TOPICS[topic]} on={topics[topic]} busy={busy} onChange={(on) => save({ ...topics, [topic]: on })} />
          ))}
        </>
      )}
      <Problem error={problem} />
    </Dialog>
  );
}

type SwitchProps = { label: string; hint?: string; on: boolean; busy: boolean; onChange: (on: boolean) => void };
const Switch = ({ label, hint, on, busy, onChange }: SwitchProps) => (
  <label className="switch">
    <span>
      {label}
      {hint && <small>{hint}</small>}
    </span>
    <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(event) => onChange(event.target.checked)} />
  </label>
);
