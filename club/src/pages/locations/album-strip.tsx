import { useRef, type MouseEvent, type PointerEvent } from "react";
import type { ClubAlbum } from "../../model/club";
import { Cover, dateText } from "../albums/album-card";

const DRAG_PIXELS = 12;
/** The albums of a place in one row. A mouse can drag the row; a finger scrolls it anyway. */
export function AlbumStrip({ albums }: { albums: ClubAlbum[] }) {
  const drag = useRef({ from: 0, scrolled: 0, moved: false, down: false });
  const press = ({ pointerType, button, clientX, currentTarget }: PointerEvent) => {
    if (pointerType === "mouse" && button === 0) drag.current = { from: clientX, scrolled: currentTarget.scrollLeft, moved: false, down: true };
  };
  const move = ({ clientX, currentTarget, buttons }: PointerEvent) => {
    const { from, scrolled, down, moved } = drag.current;
    if (!down || buttons === 0 || (!moved && Math.abs(clientX - from) < DRAG_PIXELS)) return;
    drag.current.moved = true;
    currentTarget.scrollLeft = scrolled - (clientX - from);
  };
  /** The mouse goes up over an album at the end of a drag. That is no click on the album. */
  const click = (event: MouseEvent) => {
    if (drag.current.moved) event.preventDefault();
    drag.current = { ...drag.current, moved: false, down: false };
  };
  if (albums.length === 0) return null;
  return (
    <div className="album-strip" onPointerDown={press} onPointerMove={move} onClickCapture={click} onDragStart={(event) => event.preventDefault()}>
      {albums.map((album) => (
        <a key={album.id} className={`album-tile ${album.isNew ? "new" : ""}`} href={album.url} target="_blank" rel="noopener noreferrer">
          <Cover album={album} size={400} />
          <strong dir="auto">{album.title}</strong>
          <small>{dateText(album)}</small>
        </a>
      ))}
    </div>
  );
}
