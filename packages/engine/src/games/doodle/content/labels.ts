import type { DoodleSource } from "../logic.js";

type DoodleLabel = NonNullable<DoodleSource["labels"]>[number];

// Checks that a Doodle source's text labels (axis years and values, names)
// fit on the board. The board draws labels at 34px bold (engine CSS
// `.ag-dd__label`) on a canvas 1000 units wide, and SVG text that runs past
// the edge is simply cut off: "-29.7" loses its minus sign and the axis reads
// the wrong way. Widths here are a generous estimate (a little wider than the
// usual system bold fonts), so a label that passes fits in any of them.

const BOARD_WIDTH = 1000;
const FONT = 34;
/** Character widths in em, rounded up. */
const NARROW = /[.,:;'|!il1 ]/;
const SIGN = /[-−–+()]/;
const WIDE = /[%MWmw@]/;

export function estimateLabelWidth(text: string): number {
  let em = 0;
  for (const ch of text)
    em += NARROW.test(ch) ? 0.34 : SIGN.test(ch) ? 0.44 : WIDE.test(ch) ? 0.92 : 0.64;
  return em * FONT;
}

/** Left and right edge of a label as drawn (board units). */
function extent(l: DoodleLabel): [number, number] {
  const w = estimateLabelWidth(l.text);
  const anchor = l.anchor ?? "middle";
  const left = anchor === "start" ? l.x : anchor === "end" ? l.x - w : l.x - w / 2;
  return [left, left + w];
}

/**
 * Problems with a source's labels, e.g. `label "-29.7" runs 27 units off the left edge`.
 * Labels with `alt` spots are skipped: the board moves those, or leaves them out.
 */
export function doodleLabelProblems(source: {
  height: number;
  labels?: DoodleLabel[] | null;
}): string[] {
  const out: string[] = [];
  for (const l of source.labels ?? []) {
    if (l.alt?.length) continue;
    const [left, right] = extent(l);
    if (left < 0) out.push(`label "${l.text}" runs ${Math.ceil(-left)} units off the left edge`);
    if (right > BOARD_WIDTH)
      out.push(`label "${l.text}" runs ${Math.ceil(right - BOARD_WIDTH)} units off the right edge`);
    if (l.y - FONT * 0.78 < 0) out.push(`label "${l.text}" is cut off at the top`);
    if (l.y + FONT * 0.24 > source.height) out.push(`label "${l.text}" is cut off at the bottom`);
  }
  return out;
}
