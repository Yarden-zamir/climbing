import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import FULL from "../../../static/knowledge-full.webp?url";
import PREVIEW from "../../../static/knowledge-preview.webp?url";
import { fit, move, zoom, type View } from "../model/viewport";

// A daily job of the repository draws both pictures (scripts/snapshot_knowledge.py).

/** The diagram in units of its own, because the preview and the lossless picture have different numbers of pixels. */
const WIDTH = 2000;
const LIVE = "https://link.excalidraw.com/readonly/AtAowLIPvMThzN3XHsEf";
const DOUBLE_TAP_MS = 350;
const KEY_STEP = 60;

/** The diagram of what the club knows: drag to move, scroll or pinch to zoom, double tap to look closer. */
export function KnowledgePage() {
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef({ at: 0, moved: 0 });
  // null shows the whole diagram, also after the window changes its size.
  const [view, setView] = useState<View | null>(null);
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight - 70 });
  const [source, setSource] = useState(PREVIEW);
  // The height is a guess until the picture is there: a daily job replaces it, and the diagram grows.
  const [picture, setPicture] = useState({ width: WIDTH, height: WIDTH });

  const change = (next: (view: View) => View) => setView((current) => next(current ?? fit(picture, size)));
  const zoomAt = (factor: number, x = size.width / 2, y = size.height / 2) =>
    change((current) => zoom(current, factor, { x, y }, picture, size));
  const moveBy = (dx: number, dy: number) => change((current) => move(current, dx, dy, picture, size));

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(frame.current!);
    const full = new Image();
    full.onload = () => setSource(FULL);
    full.src = FULL;
    return () => {
      observer.disconnect();
      full.onload = null;
    };
  }, []);

  const latest = useRef({ zoomAt, moveBy });
  latest.current = { zoomAt, moveBy };
  useEffect(() => {
    const element = frame.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault(); // React listens passively, so it could not keep the page from scrolling.
      const { left, top } = element.getBoundingClientRect();
      const at = [event.clientX - left, event.clientY - top] as const;
      if (event.ctrlKey || event.metaKey) latest.current.zoomAt(Math.exp(-event.deltaY * 0.01), ...at);
      else if (isMouseWheel(event)) latest.current.zoomAt(event.deltaY < 0 ? 1.2 : 1 / 1.2, ...at);
      else latest.current.moveBy(-event.deltaX, -event.deltaY);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const place = (event: PointerEvent<HTMLDivElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button || (event.target as Element).closest(".knowledge-controls")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, place(event));
    tap.current.moved = 0;
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = place(event);
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, now);
    tap.current.moved += Math.hypot(now.x - before.x, now.y - before.y);
    if (!other) return moveBy(now.x - before.x, now.y - before.y);
    const spread = (point: typeof now) => Math.hypot(point.x - other.x, point.y - other.y) || 1;
    zoomAt(spread(now) / spread(before), (now.x + other.x) / 2, (now.y + other.y) / 2);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId) || tap.current.moved > 10) return;
    const again = event.timeStamp - tap.current.at < DOUBLE_TAP_MS;
    tap.current.at = again ? 0 : event.timeStamp;
    const { x, y } = place(event);
    if (again) zoomAt(2, x, y);
  };
  const key = (event: KeyboardEvent) => {
    const work: Record<string, () => void> = {
      "+": () => zoomAt(1.3),
      "=": () => zoomAt(1.3),
      "-": () => zoomAt(1 / 1.3),
      "0": () => setView(null),
      ArrowLeft: () => moveBy(KEY_STEP, 0),
      ArrowRight: () => moveBy(-KEY_STEP, 0),
      ArrowUp: () => moveBy(0, KEY_STEP),
      ArrowDown: () => moveBy(0, -KEY_STEP),
    };
    if (!work[event.key]) return;
    event.preventDefault();
    work[event.key]!();
  };

  const { x, y, scale } = view ?? fit(picture, size);
  return (
    <div
      ref={frame}
      className="knowledge"
      tabIndex={0}
      aria-label="Climbing knowledge diagram. Drag to pan, scroll or pinch to zoom."
      onPointerDown={press}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
      onKeyDown={key}
    >
      <img
        src={source}
        {...picture}
        onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
          setPicture({ width: WIDTH, height: (WIDTH * naturalHeight) / naturalWidth })
        }
        style={{ transform: `translate(${x}px, ${y}px) scale(${scale})` }}
        alt="Climbing knowledge diagram: sport climbing procedures, partner checks, knots, belay devices and self belay"
        draggable={false}
      />
      <div className="knowledge-controls">
        <button aria-label="Zoom in" onClick={() => zoomAt(1.4)}>+</button>
        <button aria-label="Zoom out" onClick={() => zoomAt(1 / 1.4)}>−</button>
        <button className="fit" aria-label="Fit to screen" onClick={() => setView(null)}>Fit</button>
        <a href={LIVE} target="_blank" rel="noopener" title="Open the live diagram in Excalidraw">Excalidraw ↗</a>
      </div>
    </div>
  );
}

/** A mouse wheel turns in whole large steps. Two fingers on a trackpad move in small ones, and those pan. */
const isMouseWheel = (event: WheelEvent) =>
  event.deltaMode !== 0 || (Math.abs(event.deltaY) >= 40 && event.deltaX === 0 && Number.isInteger(event.deltaY));
