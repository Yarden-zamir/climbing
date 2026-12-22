import { useEffect, useRef } from "react";
import { explain } from "../errors";
import { signal } from "../signal";

type Toast = { id: number; text: string; tone: "info" | "success" | "error" };
const toasts = signal<Toast[]>([]);
let next = 1;

const close = (id: number) => toasts.set(toasts.get().filter((toast) => toast.id !== id));

export function toast(text: string, { tone = "info" }: Partial<Pick<Toast, "tone">> = {}) {
  const id = next++;
  toasts.set([...toasts.get(), { id, text, tone }]);
  setTimeout(() => close(id), tone === "error" ? 8000 : 4000);
}
/** Shows a failure that belongs to no form. */
export const toastProblem = (error: unknown) => toast(explain(error), { tone: "error" });

export function Toasts() {
  const list = toasts.use();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Opening the box again puts it above a dialog that opened later. An iPhone before iOS 17 has no popovers: it shows the
    // box all the time, below an open dialog.
    if (list.length) box.current?.hidePopover?.();
    if (list.length) box.current?.showPopover?.();
  }, [list]);
  return (
    <div className="toasts" role="status" popover="manual" ref={box}>
      {list.map(({ id, text, tone }) => (
        <div key={id} className={`toast ${tone}`}>
          <span>{text}</span>
          <button className="close" aria-label="Close" onClick={() => close(id)}>×</button>
        </div>
      ))}
    </div>
  );
}
