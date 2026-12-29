// Works out how each shot of a story went (how far, how long, and when it hits things) and writes that into the story:
// tsx scripts/promo-shots.mts src/promo/stories/<name>.json …
import { readFileSync, writeFileSync } from "node:fs";
import { holeFor } from "../../../packages/engine/src/games/putty/day";
import { type ItemId, type Swing, simulate } from "../../../packages/engine/src/games/putty/items";

interface StoryShot extends Record<string, unknown> {
  date: string;
  variant: number;
  item: ItemId;
  from: { x: number; y: number };
  swing: Swing;
}

for (const file of process.argv.slice(2)) {
  const story = JSON.parse(readFileSync(file, "utf8"));
  for (const [id, s] of Object.entries(story.shots as Record<string, StoryShot>)) {
    const hole = holeFor(s.date, s.variant);
    const r = simulate(hole, s.from, s.item, s.swing);
    const last = r.frames[r.frames.length - 1];
    s.par = hole.par;
    s.outcome = r.outcome;
    s.far = Math.round(Math.hypot(last.x - s.from.x, last.y - s.from.y) * 10) / 10;
    s.sec = Math.round(r.duration * 100) / 100;
    const events: Record<string, number> = {};
    s.events = events;
    for (const e of r.events) events[e.kind] ??= Math.round(e.t * 100) / 100;
    console.log(
      file.replace(/.*\//, ""),
      id,
      s.item,
      `par ${s.par}`,
      s.outcome,
      `${s.far} m`,
      `${s.sec} s`,
      JSON.stringify(s.events),
    );
  }
  writeFileSync(file, `${JSON.stringify(story, null, 1)}\n`);
}
