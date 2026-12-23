/**
 * An open form holds a lock, so the service worker can see that text would get lost. The browser takes the lock back when
 * the window closes. The lock does not say which window has the form: browsers disagree about that id.
 */
const FORM_LOCK = "club-open-form";

/** Takes the lock and returns what gives it back: `useEffect(holdForm, [])`. */
export function holdForm(): () => void {
  let close!: () => void;
  const closed = new Promise<void>((resolve) => (close = resolve));
  void navigator.locks.request(FORM_LOCK, { mode: "shared" }, () => closed);
  return close;
}

export const isFormOpen = async () => (await navigator.locks.query()).held!.some(({ name }) => name === FORM_LOCK);
