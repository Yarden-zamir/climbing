import { useEffect, useRef, useState, type PointerEvent, type TouchEvent } from "react";
import { useAddForm } from "../../account/add-form";
import { intoColumns } from "../../model/columns";
import { formatMoment } from "../../model/dates";
import type { Club } from "../../model/club";
import type { Kept, Meme } from "../../model/rows";
import { pictureUrl } from "../../pictures";
import { Fab, Fabs } from "../../ui/overlay";
import { MemeForm } from "./meme-form";
import { MemeMenu } from "./meme-menu";

const DATE_LINE = 0.15;
/** The height of a card, as a part of its width. */
const heightOf = (meme: Meme) =>
  meme.pictures.reduce((sum, { width = 1, height = 1 }) => sum + height / width, DATE_LINE);

export function MemesPage({ club: { memes } }: { club: Club }) {
  const adding = useAddForm();
  const columns = useColumnCount();
  const [chosen, setChosen] = useState<Kept<Meme> | null>(null);
  return (
    <>
      {memes.length === 0 && (
        <section className="message">
          <h2>No memes yet</h2>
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
      <Fabs><Fab tone="add" icon="➕" label="Add memes" onClick={adding.start} /></Fabs>
      {adding.open && <MemeForm onClose={adding.close} />}
      {chosen && <MemeMenu meme={chosen} onClose={() => setChosen(null)} />}
    </>
  );
}

const LONG_PRESS_MS = 600;
/** A long press opens the menu on a phone, a right click on a computer, and the button for everybody else. */
function MemeCard({ meme, onMenu }: { meme: Kept<Meme>; onMenu: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const opened = useRef(false);
  const release = () => clearTimeout(timer.current);
  const press = (event: PointerEvent) => {
    opened.current = false;
    if (event.pointerType === "touch") timer.current = setTimeout(() => (onMenu(), (opened.current = true)), LONG_PRESS_MS);
  };
  /** The finger goes up over the open menu. That is no tap on the menu, or next to it. */
  const lift = (event: TouchEvent) => opened.current && event.preventDefault();
  return (
    <article
      className="meme-card"
      onContextMenu={(event) => (event.preventDefault(), release(), onMenu())}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onTouchEnd={lift}
    >
      {meme.pictures.map((picture) => (
        <img key={picture.upload} src={pictureUrl(picture)} width={picture.width} height={picture.height} alt="Meme" loading="lazy" draggable={false} />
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
