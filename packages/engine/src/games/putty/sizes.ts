// How big each item looks. Drawn at one true scale, a baseball beside a frisbee
// is a dot on a phone, so small things are shown larger than life: the order
// of sizes stays true, the gaps between them are narrower.

import type { ItemId } from "./items.js";

/** Real sizes, metres: radius, or half the length. */
export const TRUE_SIZE: Record<ItemId, number> = {
  driver: 0.0213,
  softball: 0.0485,
  baseball: 0.0366,
  tennis: 0.0335,
  frisbee: 0.137,
  football: 0.14,
  soccer: 0.11,
  bow: 0.4,
  javelin: 1.3,
  cornhole: 0.076,
  croquet: 0.046,
  lacrosse: 0.0318,
  boomerang: 0.2,
  puck: 0.038,
  plane: 0.12,
};

/** The frisbee is the one drawn true to life; the rest are sized against it. */
const LIFE = TRUE_SIZE.frisbee;

/** The size an item is shown at, metres. A golf ball stays small enough for its cup. */
export const shownSize = (item: ItemId): number =>
  item === "driver" ? 0.034 : LIFE * (TRUE_SIZE[item] / LIFE) ** 0.58;

/** Pixels per metre close up, for an item in your hand or at your feet. */
const HELD_SCALE = 280;

/** An item's radius close up, in pixels. */
export const heldRadius = (item: ItemId): number => HELD_SCALE * shownSize(item);
