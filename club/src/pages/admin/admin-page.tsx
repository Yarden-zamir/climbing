import { useState } from "react";
import { signIn } from "../../account/sign-in";
import { mayAdminister } from "../../model/access";
import type { Club } from "../../model/club";
import { useMe } from "../../site";
import { useVisitor } from "../../visitor";
import { Announcement } from "./announcement";
import { Catalog } from "./catalog";
import { Dashboard } from "./dashboard";
import { JoinRequests } from "./join-requests";

const SECTIONS = {
  Dashboard: ({ club }: { club: Club }) => <Dashboard club={club} />,
  "Join Requests": () => <JoinRequests />,
  "Skills & Attributes": ({ club }: { club: Club }) => <Catalog club={club} />,
  Notifications: () => <Announcement />,
};
type Section = keyof typeof SECTIONS;

/** What only administrators do. They change climbers, albums, places and memes on the pages of those. */
export function AdminPage({ club }: { club: Club }) {
  const visitor = useVisitor();
  const { data: me, loading } = useMe();
  const [section, setSection] = useState<Section>("Dashboard");
  // Once open, the page stays: the visitor is checked again on every return to the window, and somebody may be typing.
  const [open, setOpen] = useState(mayAdminister(visitor));
  if (!open && mayAdminister(visitor)) setOpen(true);
  if (!open && loading && !me) return null;
  if (!open)
    return (
      <section className="message">
        <h1>For administrators</h1>
        <p>This page is for the administrators of the club.</p>
        {!visitor.signedIn && <button className="button primary" onClick={() => signIn("/admin")}>Sign in</button>}
      </section>
    );
  const Content = SECTIONS[section];
  return (
    <div className="admin">
      <h1>Admin Panel</h1>
      <div className="tabs" role="tablist">
        {(Object.keys(SECTIONS) as Section[]).map((name) => (
          <button key={name} role="tab" aria-selected={name === section} onClick={() => setSection(name)}>{name}</button>
        ))}
      </div>
      <Content club={club} />
    </div>
  );
}
