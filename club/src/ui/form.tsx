import { useEffect, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { holdForm } from "../open-form";
import { Problem } from "./problem";

/** One piece of work that a person started: whether it still runs, and why it failed. */
export function useWork() {
  const [state, setState] = useState<{ busy: boolean; problem: unknown }>({ busy: false, problem: null });
  const run = async (work: () => Promise<unknown>) => {
    setState({ busy: true, problem: null });
    try {
      await work();
      setState({ busy: false, problem: null });
    } catch (error) {
      setState({ busy: false, problem: error });
    }
  };
  return { ...state, run };
}

type FormProps = {
  submit: string;
  /** Why the form cannot be sent yet. The button shows it and stays off. */
  missing?: string | null;
  onSubmit: () => Promise<unknown>;
  children: ReactNode;
  onDelete?: (() => Promise<unknown>) | undefined;
};
export function Form({ submit, missing, onSubmit, onDelete, children }: FormProps) {
  const { busy, problem, run } = useWork();
  useEffect(holdForm, []);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation(); // A form in a dialog of another form is its own form.
        void run(onSubmit);
      }}
    >
      {children}
      <Problem error={problem} />
      <div className="actions">
        {onDelete && (
          <button type="button" className="button danger" disabled={busy} onClick={() => run(onDelete)}>🗑️ Delete</button>
        )}
        <button className="button primary wide" disabled={busy || Boolean(missing)}>{busy ? "Saving…" : (missing ?? submit)}</button>
      </div>
    </form>
  );
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
  label: string;
  onChange: (value: string) => void;
  problem?: string | null;
};
export function Field({ label, onChange, problem, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} aria-invalid={Boolean(problem)} onChange={(event) => onChange(event.target.value)} />
      {problem && <p className="problem">{problem}</p>}
    </div>
  );
}

type ChipsProps = {
  label: string;
  names: readonly string[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
  /** Shown as chosen, and not up for a change here. */
  fixed?: readonly string[];
};
export function Chips({ label, names, chosen, onChange, fixed = [] }: ChipsProps) {
  const toggle = (name: string) =>
    onChange(chosen.includes(name) ? chosen.filter((each) => each !== name) : [...chosen, name]);
  return (
    <fieldset className="chips">
      <legend>{label}</legend>
      {names.length === 0 && <p className="hint">Nothing here yet.</p>}
      {names.map((name) => (
        <button
          key={name}
          type="button"
          className="chip"
          aria-pressed={fixed.includes(name) || chosen.includes(name)}
          disabled={fixed.includes(name)}
          onClick={() => toggle(name)}
        >
          {fixed.includes(name) && "✓ "}
          {name}
        </button>
      ))}
    </fieldset>
  );
}
