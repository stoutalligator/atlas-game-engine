import { holeFor } from "../../../../packages/engine/src/games/putty/day";
import { type GolfHole, groundZ } from "../../../../packages/engine/src/games/putty/hole";
import { type Projector, makeProjector } from "../../../../packages/engine/src/games/putty/render";

/** The same real holes, spots and cameras for every look, so they compare fairly. */
export interface LookScene {
  name: string;
  hole: GolfHole;
  ball: { x: number; y: number; up: number };
  project(w: number, h: number): Projector;
}

function scene(
  name: string,
  date: string,
  up: number,
  spot: (h: GolfHole) => [number, number],
): LookScene {
  // (Sunny in every look, so only the drawing differs.)
  const hole: GolfHole = { ...holeFor(date, 0), weather: "sunny" };
  const [bx, by] = spot(hole);
  const yaw = Math.atan2(hole.pin.y - by, hole.pin.x - bx);
  return {
    name,
    hole,
    ball: { x: bx, y: by, up },
    project(w, h) {
      const x = bx - Math.cos(yaw) * 4.6;
      const y = by - Math.sin(yaw) * 4.6;
      const z = Math.max(groundZ(hole, x, y), groundZ(hole, bx, by)) + 1.9 + up * 1.15;
      const cam = { x, y, z, yaw, pitch: up ? 0.2 : 0.1 };
      return makeProjector(cam, { w, h, focal: h * 1.05, cx: w / 2, cy: h * 0.44 });
    },
  };
}

export const SCENES: Record<string, LookScene> = {
  park: scene("Parkland, second shot", "2026-12-27", 2.2, (h) => [h.pin.x * 0.42 - 1, 207]),
  island: scene("Island Green, approach", "2027-01-01", 6.5, (h) => [h.pin.x + 22, h.pin.y - 58]),
};
