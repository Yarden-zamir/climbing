import { expect, it } from "vitest";
import { intoColumns } from "../../src/model/columns";
import { fit, move, zoom } from "../../src/model/viewport";

it("fills the shortest column next", () => {
  expect(intoColumns([5, 1, 1, 1, 3], 2, (height) => height)).toEqual([[5], [1, 1, 1, 3]]);
  expect(intoColumns([1], 3, () => 1)).toEqual([[1], [], []]);
});

const picture = { width: 2000, height: 1000 };
const frame = { width: 1000, height: 800 };
it("keeps the point under the finger while it zooms, and a part of the picture in the frame", () => {
  const start = fit(picture, frame);
  expect(start).toEqual({ x: 0, y: 0, scale: 0.5 });
  const at = { x: 300, y: 200 };
  const near = zoom(start, 2, at, picture, frame);
  expect([(at.x - near.x) / near.scale, (at.y - near.y) / near.scale]).toEqual([600, 400]);
  expect(zoom(start, 1000, at, picture, frame).scale).toBe(6);
  expect(move(start, 1e6, -1e6, picture, frame)).toMatchObject({ x: 1000 - 1000 / 3, y: 500 / 3 - 500 });
});
