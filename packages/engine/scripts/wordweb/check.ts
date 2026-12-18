/**
 * Validates WordWeb content (run after editing the bank or the queue):
 *
 *   pnpm --filter @stoutalligator/engine wordweb:check
 *
 * - every bank file parses; no unsafe, brand, proper-noun or unapproved
 *   abbreviation answers; no category listed twice
 * - every queued puzzle passes every hard layout, unlock, safety and
 *   recurrence rule, re-run here rather than trusted from the file
 * - at least 7 validated days from today
 */
import {
  QUEUE_DEFAULTS,
  allPass,
  answerPolicyProblem,
  checkCategorySafety,
  checkRecurrence,
  emptyQueue,
  failures,
  futureDays,
  historyFromQueue,
  nearDuplicates,
  normalizeWord,
  validateLayout,
  validateStart,
  validateUnlockGraph,
} from "../../src/games/wordweb/logic.js";

import { WORDWEB_RECURRENCE, openQueue, readBankFiles, todayKey } from "./content";

const problems: string[] = [];
const notes: string[] = [];
const warn = (msg: string) => problems.push(msg);

// ── Bank ────────────────────────────────────────────────────────────────
let bankAnswers = 0;
try {
  const files = readBankFiles();
  const bank = files.flatMap((f) => f.categories);
  // One file per category group, named after it.
  for (const f of files)
    for (const c of f.categories)
      if (`${c.group}.json` !== f.file)
        warn(`bank/${f.file}: ${c.id} has group "${c.group}"; move it to ${c.group}.json`);
  const ids = new Set<string>();
  for (const c of bank) {
    if (ids.has(c.id)) warn(`bank: category id ${c.id} appears twice`);
    ids.add(c.id);
    const cat = checkCategorySafety(c.category);
    if (!cat.ok) warn(`bank ${c.id}: ${cat.detail}`);
    const grids: string[] = [];
    for (const a of c.answers) {
      bankAnswers++;
      const problem = answerPolicyProblem(a, !!c.actuarial);
      if (problem) warn(`bank ${c.id}: ${problem}`);
      const g = normalizeWord(a.display);
      if (g) grids.push(g);
    }
    // Fine in the bank: the pipeline never puts both in one puzzle.
    for (const d of nearDuplicates(grids)) notes.push(`${c.id}: ${d}`);
    for (const m of c.alsoValid ?? [])
      if (!normalizeWord(m)) warn(`bank ${c.id}: alsoValid "${m}" isn't letters`);
  }
  console.log(`Bank: ${bank.length} categories, ${bankAnswers} answers.`);
} catch (err) {
  warn((err as Error).message);
}

// ── Queue ───────────────────────────────────────────────────────────────
// The queue lives in the database: checked when DATABASE_URL is set, otherwise only the bank is.
const withQueue = !!process.env.DATABASE_URL;
const { queue, errors } = withQueue
  ? await openQueue()
  : { queue: emptyQueue(), errors: [] as string[] };
if (!withQueue) console.log("No DATABASE_URL: checked the bank only.");
for (const e of errors) warn(`queue: ${e}`);
const history = historyFromQueue(queue);
for (const [date, r] of Object.entries(queue.days)) {
  const p = r.puzzle;
  const start = p.answers.find((a) => a.id === p.start);
  const hard = [
    ...validateLayout(p.answers, { rows: p.rows, cols: p.cols }),
    ...validateUnlockGraph(p.answers, p.start),
    validateStart(start, p.revealed),
  ];
  if (!allPass(hard)) warn(`queue ${date}: ${failures(hard).join("; ")}`);
  const unsafe = [
    checkCategorySafety(p.category),
    ...r.answers.map((a) => answerPolicyProblem(a, r.actuarial)),
  ].filter((x) => x && (typeof x === "string" || !x.ok));
  if (unsafe.length) warn(`queue ${date}: content policy — ${JSON.stringify(unsafe)}`);
  const rec = checkRecurrence(
    {
      date,
      categoryId: r.categoryId,
      group: r.categoryGroup,
      actuarial: r.actuarial,
      answers: p.answers.map((a) => a.grid),
    },
    history.filter((h) => h.date !== date),
    WORDWEB_RECURRENCE,
  );
  if (!allPass(rec)) warn(`queue ${date}: ${failures(rec).join("; ")}`);
}
const ahead = futureDays(queue, todayKey());
console.log(
  `Queue: ${Object.keys(queue.days).length} day(s), ${ahead.length} from today (through ${ahead.at(-1) ?? "—"}), ${queue.evergreen.length} evergreen.`,
);
if (withQueue && ahead.length < QUEUE_DEFAULTS.minFutureDays)
  warn(
    `queue: only ${ahead.length} validated day(s) ahead; run pnpm --filter @stoutalligator/engine wordweb:plan`,
  );

if (notes.length)
  console.log(
    `Note: ${notes.length} near-duplicate pair(s) in the bank are kept out of the same puzzle (${notes.slice(0, 4).join("; ")}${notes.length > 4 ? "; …" : ""}).`,
  );

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log("All WordWeb content passes.");
