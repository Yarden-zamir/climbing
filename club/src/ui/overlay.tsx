/** The round buttons in the corner of a page, and the panel that one of them opens. */
import { useEffect, useRef, type ReactNode } from "react";

export const Fabs = ({ children }: { children: ReactNode }) => <div className="fabs">{children}</div>;

type FabProps = { tone: "add" | "edit" | "find"; icon: string; label: string; active?: boolean; onClick: () => void };
export const Fab = ({ tone, icon, label, active = false, onClick }: FabProps) => (
  <button className={`fab ${tone}`} title={label} aria-label={label} aria-pressed={active} onClick={onClick}>
    <span aria-hidden>{icon}</span>
  </button>
);

/** Calls `leave` on Escape and on a press outside of the element. */
export function useLeave<E extends HTMLElement>(leave: () => void, active = true) {
  const element = useRef<E>(null);
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    if (!active) return;
    const press = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!element.current?.contains(target) && !target.closest(".fab, dialog, .toasts")) latest.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) latest.current();
    };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("keydown", key);
    };
  }, [active]);
  return element;
}

type PanelProps = { title: string; onClose: () => void; children: ReactNode; footer: ReactNode };
export function Panel({ title, onClose, children, footer }: PanelProps) {
  const element = useLeave<HTMLElement>(onClose);
  return (
    <section ref={element} className="panel" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="close" aria-label="Close" onClick={onClose}>×</button>
      </header>
      <div className="panel-body">{children}</div>
      <footer>{footer}</footer>
    </section>
  );
}
