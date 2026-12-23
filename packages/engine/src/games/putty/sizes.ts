// How big each item looks. Drawn at one true scale, a baseball beside a frisbee
// is a dot on a phone, so small things are shown larger than life: the order
// of sizes stays true, the gaps between them are narrower.

import { type ItemId, isGolf } from "./items.js";

/** Real sizes, metres: radius, or half the length. */
export const TRUE_SIZE: Record<ItemId, number> = {
  driver: 0.0213,
  softball: 0.0485,
  baseball: 0.0366,
  tennis: 0.0335,
  frisbee: 0.106,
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
  wedge: 0.0213,
  aeroring: 0.16,
  flyer: 0.136,
  vortex: 0.16,
  volleyball: 0.105,
  fieldgoal: 0.14,
};

/** Something this size is drawn true to life; the rest are sized against it. */
const LIFE = 0.137;

/** The size an item is shown at, metres. A golf ball stays small enough for its cup. */
export const shownSize = (item: ItemId): number =>
  isGolf(item) ? 0.034 : LIFE * (TRUE_SIZE[item] / LIFE) ** 0.58;

/** Pixels per metre close up, for an item in your hand or at your feet. */
const HELD_SCALE = 280;

/** An item's radius close up, in pixels. */
export const heldRadius = (item: ItemId): number => HELD_SCALE * shownSize(item);
