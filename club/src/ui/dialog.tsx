import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { signal } from "../signal";

type DialogProps = { title: ReactNode; onClose: () => void; children: ReactNode; className?: string };

/** An open dialog. The browser keeps the focus inside, puts it back afterwards and closes on Escape. */
export function Dialog({ title, onClose, children, className = "" }: DialogProps) {
  const titleId = useId(); // One dialog can open another.
  const element = useRef<HTMLDialogElement>(null);
  const pressed = useRef<EventTarget>(null);
  // A layout effect ends before the dialog leaves the page. A closed dialog gives the focus back only while it is there.
  useLayoutEffect(() => {
    const dialog = element.current!;
    dialog.showModal();
    dialog.focus(); // Not the close button: that looks as if closing were the next step.
    return () => dialog.close();
  }, []);
  // A press that starts in a field and ends outside selects text. Only a whole click outside closes.
  const closeOutside = (event: MouseEvent) => {
    if (event.target === element.current && pressed.current === element.current) onClose();
  };
  return (
    <dialog
      ref={element}
      tabIndex={-1}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== element.current) return; // A file field says "cancel" too.
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => (pressed.current = event.target)}
      onClick={closeOutside}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

type Question = { title: string; text: string; yes: string; danger?: boolean };
const question = signal<(Question & { answer: (yes: boolean) => void }) | null>(null);

/** Asks before something that cannot be undone. */
export const ask = (asked: Question) =>
  new Promise<boolean>((resolve) => {
    question.get()?.answer(false);
    question.set({
      ...asked,
      answer: (yes) => {
        question.set(null);
        resolve(yes);
      },
    });
  });

export function Questions() {
  const asked = question.use();
  if (!asked) return null;
  const { title, text, yes, danger, answer } = asked;
  return (
    <Dialog title={title} className="small" onClose={() => answer(false)}>
      <p>{text}</p>
      <div className="actions">
        <button className="button" onClick={() => answer(false)}>Cancel</button>
        <button className={`button ${danger ? "danger" : "primary"}`} onClick={() => answer(true)}>{yes}</button>
      </div>
    </Dialog>
  );
}
