import type { ColorPicture } from "../library.js";
import * as C from "./colors.js";

// Shaped boards, for tests and the playground. Not part of the daily
// library: shaped puzzles reach players through the host's reviewed
// schedule. " " is void (outside the board).

export const SHAPED_SAMPLES: ColorPicture[] = [
  // A rectangle, a square and a smaller square, stacked. Two split corners.
  {
    name: "Snowman",
    palette: { K: C.BLACK, R: C.RED, W: C.WHITE_ISH, O: C.ORANGE, B: C.BROWN },
    rows: [
      "   .KK.   ",
      "   .KK.   ",
      "   KRRK   ",
      "   KKKK   ",
      "  .WWWW.  ",
      "  .KWWK.  ",
      "  .WWOO.  ",
      "  .WWWW.  ",
      "  ..WW..  ",
      "  .RRRR.  ",
      "BB.WRWW.BB",
      "..BWRWWB..",
      "..WWWKWW..",
      "..WWWWWW..",
      "..WWWKWW..",
      "...WWWW...",
    ],
  },
  // An L: a head-and-neck panel on a wide body, with an empty column beside
  // the neck so the outline doesn't trace it. One split corner.
  {
    name: "Giraffe",
    palette: { Y: C.AMBER, K: C.BLACK, B: C.BROWN },
    rows: [
      "     ..Y.Y  ",
      "     .YYYYY.",
      "     .YKYYYY",
      "     .YYY...",
      "     .YYY...",
      "     .YBY...",
      "     .YYY...",
      "...YYYBYY...",
      ".YYBYYYYB...",
      "YYYYYYBYY...",
      "Y.YYBYYYY...",
      "..Y.Y..Y.Y..",
      "..Y.Y..Y.Y..",
      "..B.B..B.B..",
    ],
  },
  // A library picture with its empty top corners carved off.
  {
    name: "Rocket",
    palette: { W: C.WHITE_ISH, R: C.RED, B: C.SKY, O: C.ORANGE, Y: C.YELLOW },
    rows: [
      "  ...RR...  ",
      "  ..RRRR..  ",
      "  ..WWWW..  ",
      "  .WWBBWW.  ",
      "  .WBBBBW.  ",
      "  .WWBBWW.  ",
      "...WWWWWW...",
      "..RWWWWWWR..",
      ".RRWWWWWWRR.",
      ".RR.OOOO.RR.",
      ".....YY.....",
      "....Y..Y....",
    ],
  },
  // Linked panels: two 7×7 boards sharing a 3×3 window.
  {
    name: "Pair of fish",
    palette: { O: C.ORANGE, K: C.BLACK, B: C.BLUE },
    panels: [
      { r: 0, c: 0, h: 7, w: 7 },
      { r: 4, c: 4, h: 7, w: 7, rowSide: "end", colSide: "end" },
    ],
    rows: [
      ".......    ",
      "..OOO..    ",
      ".OOKOO.    ",
      "OOOOOO.    ",
      ".OOOOOO....",
      "..OOO.O....",
      "....O..BB..",
      "    ..BBBB.",
      "    .BBBB..",
      "    ..BBBB.",
      "    .......",
    ],
  },
];
