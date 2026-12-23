import { Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ProfileMenu } from "./account/profile-menu";
import { SignIn, signIn } from "./account/sign-in";
import { signOut } from "./account/sign-out";
import { refresh, useClubState } from "./club-data";
import { explain, isRefused, statusOf } from "./errors";
import { isWaiting } from "./model/access";
import type { Club } from "./model/club";
import { AlbumsPage } from "./pages/albums/albums-page";
import { CrewPage } from "./pages/crew/crew-page";
import { KnowledgePage } from "./pages/knowledge";
import { MemesPage } from "./pages/memes/memes-page";
import { PrivacyPage } from "./pages/privacy";
import { Link, useRoute } from "./router";
import { SIGN_IN_PAGE, useMe, useRelease } from "./site";
import { Questions } from "./ui/dialog";
import { Boundary, part } from "./ui/problem";
import { Toasts } from "./ui/toast";
import { useVisitor } from "./visitor";

// The map library is larger than the rest of the app together, and only administrators open their page.
const LocationsPage = part(async () => (await import("./pages/locations/locations-page")).LocationsPage);
const AdminPage = part(async () => (await import("./pages/admin/admin-page")).AdminPage);

const PAGES: Record<string, { title: string; page: ComponentType<{ club: Club }> }> = {
  "/crew": { title: "Crew", page: CrewPage },
  "/albums": { title: "Albums", page: AlbumsPage },
  "/locations": { title: "Locations", page: LocationsPage },
  "/memes": { title: "Memes", page: MemesPage },
  "/admin": { title: "Admin", page: AdminPage },
};
/** Pages that show no rows, so they never wait for any. */
const TEXTS: Record<string, { title: string; page: ComponentType }> = {
  "/knowledge": { title: "Knowledge", page: KnowledgePage },
  "/privacy": { title: "Privacy Policy", page: PrivacyPage },
};
const NAV = ["/crew", "/albums", "/locations", "/knowledge", "/memes"];

export function App() {
  const { path } = useRoute();
  const current = path === "/" ? "/crew" : path;
  const entry = PAGES[current] ?? TEXTS[current];
  useEffect(() => {
    document.title = entry ? `${entry.title} · Onion Climbers` : "Onion Climbers";
  }, [entry]);
  return (
    <>
      <nav>
        {NAV.map((href) => (
          <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>
            {(PAGES[href] ?? TEXTS[href])!.title}
          </Link>
        ))}
        <ProfileMenu />
      </nav>
      <WaitingNote />
      <main key={current}>
        <Boundary fallback={(error) => <BrokenPage error={error} />}>
          <Suspense fallback={<Loading />}>
            <Page path={current} />
          </Suspense>
        </Boundary>
      </main>
      {current !== "/knowledge" && <footer className="site-footer"><Link href="/privacy">Privacy policy</Link></footer>}
      <SignIn />
      <Questions />
      <Toasts />
      <ReleaseNote />
      <ConnectionNote />
    </>
  );
}

function Page({ path }: { path: string }) {
  const { club, problem } = useClubState();
  const Text = TEXTS[path]?.page;
  // The navigation shows which page this is. Somebody who hears the page needs a heading. The other pages show one.
  const heading = NAV.includes(path) && <h1 className="unseen">{(PAGES[path] ?? TEXTS[path])!.title}</h1>;
  if (Text) return <>{heading}<Text /></>;
  const ClubPage = PAGES[path]?.page;
  if (!ClubPage) return <Message title="There is no such page"><Link className="button primary" href="/crew">Go to the crew</Link></Message>;
  if (club)
    return (
      <>
        {isRefused(problem) && <EndedNote ended={statusOf(problem) === 403 ? "You cannot open the club any more." : "You are not signed in any more."} />}
        {heading}
        <ClubPage club={club} />
      </>
    );
  if (!problem) return <Loading />;
  if (isRefused(problem))
    return (
      <Message title="The club is for its members" text="Sign in to see it.">
        <button className="button primary" onClick={() => signIn()}>Sign in</button>
      </Message>
    );
  return (
    <Message title="The club could not load" text={explain(problem)}>
      <button className="button primary" onClick={() => refresh()}>Try again</button>
    </Message>
  );
}

/** The page stays, because somebody may be typing. The sign-in opens in another tab for the same reason. */
const EndedNote = ({ ended }: { ended: string }) => (
  <p className="note top" role="status">
    {ended}
    <a className="button" href={SIGN_IN_PAGE} target="_blank" rel="noopener">Sign in</a>
  </p>
);

const Loading = () => <div className="loading" role="status" aria-label="Loading" />;

const Message = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <section className="message">
    <h1>{title}</h1>
    {text && <p>{text}</p>}
    {children}
  </section>
);

const BrokenPage = ({ error }: { error: unknown }) => (
  <Message title="This page did not load" text={explain(error)}>
    <button className="button primary" onClick={() => location.reload()}>Load again</button>
  </Message>
);

/** For somebody who has signed in and is no member: without this note, every button would ask to sign in again. */
function WaitingNote() {
  if (!isWaiting(useVisitor())) return null;
  return (
    <p className="note top" role="status">
      You are signed in, but this address is no member of the club yet. You can look around.
      <button className="button" onClick={() => signOut()}>Logout</button>
    </p>
  );
}

function ReleaseNote() {
  const [closed, setClosed] = useState(false);
  // An open form keeps its text: the app never loads again on its own.
  const { offer } = useRelease(() => true);
  if (!offer || closed) return null;
  return (
    <p className="note bottom" role="status">
      New version available
      <button className="button primary" onClick={() => offer.update()}>Refresh</button>
      <button className="close" aria-label="Close" onClick={() => setClosed(true)}>×</button>
    </p>
  );
}

function ConnectionNote() {
  const [online, setOnline] = useState(navigator.onLine);
  const { refresh: checkVisitor } = useMe();
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) return;
      checkVisitor(); // A member who started without a connection is a guest until now.
      void refresh();
    };
    addEventListener("online", update);
    addEventListener("offline", update);
    return () => {
      removeEventListener("online", update);
      removeEventListener("offline", update);
    };
  }, []);
  return online ? null : <p className="note bottom" role="status">🔴 Offline mode</p>;
}
