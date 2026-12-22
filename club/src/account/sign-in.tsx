import { useState } from "react";
import { GUEST, mayAdd } from "../model/access";
import { signal } from "../signal";
import { askToJoin, login, me, useMe } from "../site";
import { Dialog } from "../ui/dialog";
import { Field, Form } from "../ui/form";

/** Where to go on after the sign-in, or null while the dialog is closed. */
const destination = signal<string | null>(null);

/** Asks a guest to sign in. `returnTo` is the address that opens again what the guest wanted to do. */
export const signIn = (returnTo = location.pathname + location.search) => destination.set(returnTo);

/** Runs `work` for a member. A guest gets the sign-in instead, and comes back to `returnTo`. */
export function useMemberAction() {
  const { data } = useMe();
  return (work: () => void, returnTo?: string) => async () => {
    // The copy of the last visit shows before the site says who this is. A tap in between waits for the answer.
    const visitor = data ?? (await me().catch(() => GUEST));
    if (mayAdd(visitor)) work();
    else signIn(returnTo);
  };
}

export function SignIn() {
  const returnTo = destination.use();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  if (returnTo === null) return null;
  return (
    <Dialog title="Sign in to do that" className="small" onClose={() => destination.set(null)}>
      <p>Everyone can look around. Members add climbs, places and memes. You get a code by email, so there is no password.</p>
      <button className="button primary wide" onClick={() => login(returnTo)}>Sign in</button>
      <h3>Not a member yet?</h3>
      {sent ? (
        <p role="status">Your request is on its way. Somebody from the club will tell you when you can sign in.</p>
      ) : (
        <Form submit="Ask to join" onSubmit={async () => (await askToJoin(email.trim()), setSent(true))}>
          <Field label="Your email" type="email" required maxLength={254} value={email} onChange={setEmail} />
        </Form>
      )}
    </Dialog>
  );
}
