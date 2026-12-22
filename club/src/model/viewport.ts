/** Where a large picture stands in its frame, for the pan and zoom of the knowledge page. Pure functions. */
export type View = { x: number; y: number; scale: number };
type Size = { width: number; height: number };

const LARGEST = 6;
const SMALLEST = 0.5; // of the scale that shows everything

const fitScale = (picture: Size, frame: Size) => Math.min(frame.width / picture.width, frame.height / picture.height);

export function fit(picture: Size, frame: Size): View {
  const scale = fitScale(picture, frame);
  return { scale, x: (frame.width - picture.width * scale) / 2, y: 0 };
}

/** Moves the picture. A third of it always stays in the frame, so nobody can lose it. */
export function move({ x, y, scale }: View, dx: number, dy: number, picture: Size, frame: Size): View {
  const keep = (at: number, length: number, frameLength: number) =>
    Math.min(frameLength - length / 3, Math.max(length / 3 - length, at));
  return {
    scale,
    x: keep(x + dx, picture.width * scale, frame.width),
    y: keep(y + dy, picture.height * scale, frame.height),
  };
}

/** Zooms so that the point `at` of the frame stays where it is. */
export function zoom(view: View, factor: number, at: { x: number; y: number }, picture: Size, frame: Size): View {
  const scale = Math.min(LARGEST, Math.max(fitScale(picture, frame) * SMALLEST, view.scale * factor));
  const ratio = scale / view.scale;
  const moved = { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
  return move(moved, 0, 0, picture, frame);
}
