import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useMemberAction } from "../../account/sign-in";
import { intoColumns } from "../../model/columns";
import { formatMoment } from "../../model/dates";
import type { Club } from "../../model/club";
import type { Kept, Meme } from "../../model/rows";
import { navigate, useRoute, withParams } from "../../router";
import { Fab, Fabs } from "../../ui/overlay";
import { useVisitor } from "../../visitor";
import { MemeForm } from "./meme-form";
import { MemeMenu } from "./meme-menu";

const DATE_LINE = 0.15;
/** The height of a card, as a part of its width. */
const heightOf = (meme: Meme) =>
  meme.pictures.reduce((sum, { width = 1, height = 1 }) => sum + height / width, DATE_LINE);

export function MemesPage({ club: { memes } }: { club: Club }) {
  const visitor = useVisitor();
  const memberAction = useMemberAction();
  const { search } = useRoute();
  const columns = useColumnCount();
  const [chosen, setChosen] = useState<Kept<Meme> | null>(null);
  const add = memberAction(() => navigate(withParams({ action: "add" })), "/memes?action=add");
  return (
    <>
      {memes.length === 0 && (
        <section className="message">
          <h1>No memes yet</h1>
          <p>Be the first to share a meme!</p>
        </section>
      )}
      <div className="memes">
        {intoColumns(memes, columns, heightOf).map((cards, index) => (
          <div key={index} className="memes-column">
            {cards.map((meme) => <MemeCard key={meme.id} meme={meme} onMenu={() => setChosen(meme)} />)}
          </div>
        ))}
      </div>
      <Fabs><Fab tone="add" icon="➕" label="Add memes" onClick={add} /></Fabs>
      {search.get("action") === "add" && visitor.canUse && (
        <MemeForm onClose={() => navigate(withParams({ action: null }), { replace: true })} />
      )}
      {chosen && <MemeMenu meme={chosen} onClose={() => setChosen(null)} />}
    </>
  );
}

const LONG_PRESS_MS = 600;
/** A long press opens the menu on a phone, a right click on a computer, and the button for everybody else. */
function MemeCard({ meme, onMenu }: { meme: Kept<Meme>; onMenu: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const release = () => clearTimeout(timer.current);
  const press = (event: PointerEvent) => {
    if (event.pointerType === "touch") timer.current = setTimeout(onMenu, LONG_PRESS_MS);
  };
  return (
    <article
      className="meme-card"
      onContextMenu={(event) => (event.preventDefault(), release(), onMenu())}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      {meme.pictures.map(({ upload, url, width, height }) => (
        <img key={upload} src={url} width={width} height={height} alt="Meme" loading="lazy" draggable={false} />
      ))}
      <footer>
        <time>{formatMoment(meme.createdAt)}</time>
        <button className="more" aria-label="Meme options" onClick={onMenu}>⋯</button>
      </footer>
    </article>
  );
}

const WIDE = matchMedia("(min-width: 901px)");
const NARROW = matchMedia("(max-width: 600px)");
const columnCount = () => (WIDE.matches ? 3 : NARROW.matches ? 1 : 2);
function useColumnCount() {
  const [count, setCount] = useState(columnCount);
  useEffect(() => {
    const update = () => setCount(columnCount());
    for (const query of [WIDE, NARROW]) query.addEventListener("change", update);
    return () => {
      for (const query of [WIDE, NARROW]) query.removeEventListener("change", update);
    };
  }, []);
  return count;
}
