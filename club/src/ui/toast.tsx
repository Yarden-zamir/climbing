import { useEffect, useRef } from "react";
import { explain } from "../errors";
import { signal } from "../signal";

type Toast = { id: number; text: string; tone: "info" | "success" | "error"; action?: { label: string; run: () => void } };
const toasts = signal<Toast[]>([]);
let next = 1;

const close = (id: number) => toasts.set(toasts.get().filter((toast) => toast.id !== id));

export function toast(text: string, { tone = "info", action }: Partial<Pick<Toast, "tone" | "action">> = {}) {
  const id = next++;
  toasts.set([...toasts.get(), { id, text, tone, ...(action ? { action } : {}) }]);
  setTimeout(() => close(id), tone === "error" || action ? 8000 : 4000);
}
/** Shows a failure that belongs to no form. */
export const toastProblem = (error: unknown) => toast(explain(error), { tone: "error" });

export function Toasts() {
  const list = toasts.use();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Opening the box again puts it above a dialog that opened later.
    if (list.length) box.current?.hidePopover();
    if (list.length) box.current?.showPopover();
  }, [list]);
  return (
    <div className="toasts" role="status" popover="manual" ref={box}>
      {list.map(({ id, text, tone, action }) => (
        <div key={id} className={`toast ${tone}`}>
          <span>{text}</span>
          {action && <button onClick={() => (close(id), action.run())}>{action.label}</button>}
          <button className="close" aria-label="Close" onClick={() => close(id)}>×</button>
        </div>
      ))}
    </div>
  );
}
