import type { GamesDb } from "../../../db/client.js";
import type { Prisma } from "../../../db/generated/client.js";
import { dayPlan as puttyDayPlan } from "../day.js";
import {
  PUTTY_SCHEDULE_DAYS,
  PUTTY_VARIANTS,
  type PuttyCandidate,
  puttyCandidates,
  puttyHoleSummary,
} from "../schedule.js";
import { PUTTY_BUG_CATEGORIES, PUTTY_REJECT_REASONS } from "./constants.js";
import { addDays, firstPlannableDay, holeSummary, utcToday } from "./rules.js";
import { type PuttyFeatureFeedback, suggestionPlan } from "./suggestionPlan.js";

// The Putty content pipeline, run by packages/engine/scripts/putty/*.ts against the develop database, with a `db` the caller passes in:
//
//   1. refresh  — re-make every waiting hole with the installed engine. A hole
//                 an engine update changed goes back to review (or is retired
//                 if the bot can no longer play it in about par).
//   2. suggest  — for each date in the next three weeks, holes the engine's bot
//                 can play in about par, steered by review feedback: features
//                 that keep getting rejected get more suggestions, and "too
//                 easy" / "too hard" rejections pick harder or easier holes.
//   3. review   — an admin plays each hole, approves or rejects it, and reports
//                 bugs at /admin/games/putty
//   4. schedule — every date from the day after tomorrow gets an approved hole;
//                 the day after tomorrow, the last chance to plan it, takes the
//                 best unreviewed suggestion if nothing is approved
//   5. alert    — email admins when holes wait, bugs are open or the schedule is short
//   6. feedback — npm run putty:feedback: rejections and bug reports by
//                 feature, for the next round of generator changes in the engine
//
// Today and tomorrow (UTC) are never planned or changed: they may already be
// someone's hole. Unplanned days play variant 0.

export { type PuttyFeatureFeedback, suggestionPlan };

const json = (v: unknown) => v as Prisma.InputJsonValue;
const tomorrow = () => addDays(utcToday(), 1);

/** The data a PuttyHole row keeps from a candidate. */
const holeData = (c: PuttyCandidate) => ({
  puzzleDate: c.date,
  variant: c.variant,
  par: c.par,
  feature: c.feature,
  summary: json(Object.fromEntries(Object.entries(c).filter(([k]) => k !== "check"))),
  botBest: c.check.best,
  botMean: Math.round(c.check.mean * 100) / 100,
  fingerprint: c.fingerprint,
});

/** Only this date's `variant`, checked by the bot (null if it can't be played in about par). */
const checkOne = (date: string, variant: number): PuttyCandidate | null =>
  puttyCandidates(date, {
    count: 1,
    skip: Array.from({ length: PUTTY_VARIANTS }, (_, v) => v).filter((v) => v !== variant),
  })[0] ?? null;

export interface PuttyRefreshResult {
  /** Changed by an engine update: back in review. */
  changed: string[];
  /** Changed so the bot can't play it in about par any more. */
  retired: string[];
  /** Planned days freed by either. */
  freed: string[];
}

/**
 * Re-makes every hole nobody can have played yet (after tomorrow, waiting or
 * approved). If the installed engine makes a different hole for its date and
 * variant, the old review no longer holds.
 */
export async function refreshPuttyHoles(db: GamesDb): Promise<PuttyRefreshResult> {
  const out: PuttyRefreshResult = { changed: [], retired: [], freed: [] };
  const rows = await db.puttyHole.findMany({
    where: { puzzleDate: { gt: tomorrow() }, status: { in: ["draft", "approved"] } },
    select: {
      id: true,
      puzzleDate: true,
      variant: true,
      fingerprint: true,
      schedule: { select: { puzzleDate: true } },
    },
  });
  for (const row of rows) {
    if (puttyHoleSummary(row.puzzleDate, row.variant).fingerprint === row.fingerprint) continue;
    if (row.schedule) {
      await db.puttySchedule.delete({ where: { puzzleDate: row.schedule.puzzleDate } });
      out.freed.push(row.puzzleDate);
    }
    const c = checkOne(row.puzzleDate, row.variant);
    if (!c) {
      await db.puttyHole.update({
        where: { id: row.id },
        data: {
          status: "retired",
          reviewNote:
            "An engine update changed this hole and the bot can no longer play it in about par.",
        },
      });
      out.retired.push(row.id);
      continue;
    }
    await db.puttyHole.update({
      where: { id: row.id },
      data: {
        ...holeData(c),
        status: "draft",
        reviewNote: "An engine update changed this hole: please play it again.",
        reviewedAt: null,
        reviewedBy: null,
      },
    });
    out.changed.push(row.id);
  }
  return out;
}

/** Reviews and bug reports, by feature. */
export async function puttyFeedback(db: GamesDb): Promise<Map<string, PuttyFeatureFeedback>> {
  const [holes, reports] = await Promise.all([
    db.puttyHole.findMany({
      select: { feature: true, status: true, rejectReason: true, botMean: true, par: true },
    }),
    db.puttyHoleReport.findMany({
      where: { status: "open" },
      select: { hole: { select: { feature: true } } },
    }),
  ]);
  const out = new Map<string, PuttyFeatureFeedback>();
  const get = (feature: string) => {
    let f = out.get(feature);
    if (!f) {
      f = {
        feature,
        suggested: 0,
        approved: 0,
        rejected: 0,
        reasons: {},
        openReports: 0,
        approvedTilt: null,
      };
      out.set(feature, f);
    }
    return f;
  };
  const tilts = new Map<string, number[]>();
  for (const h of holes) {
    const f = get(h.feature);
    f.suggested++;
    if (h.status === "approved") {
      f.approved++;
      tilts.set(h.feature, [...(tilts.get(h.feature) ?? []), h.botMean - h.par]);
    }
    if (h.status === "rejected") {
      f.rejected++;
      const r = h.rejectReason ?? "other";
      f.reasons[r] = (f.reasons[r] ?? 0) + 1;
    }
  }
  for (const r of reports) get(r.hole.feature).openReports++;
  for (const [feature, t] of tilts)
    get(feature).approvedTilt = t.reduce((a, b) => a + b, 0) / t.length;
  return out;
}

/** Sorts candidates by the lean: harder (bot needs more strokes) first, easier first, or as made. */
function byLean(cands: PuttyCandidate[], lean: -1 | 0 | 1): PuttyCandidate[] {
  if (!lean) return cands;
  return [...cands].sort((a, b) => lean * (b.check.mean - b.par - (a.check.mean - a.par)));
}

export interface PuttySuggestResult {
  created: string[];
  /** Dates where the engine ran out of variants the bot can play. */
  short: string[];
}

/**
 * Suggests holes for the dates from the day after tomorrow (or a later
 * `start`) for `days`: enough waiting holes per date that a reviewer has a
 * choice. Rejected and retired variants are never suggested again. Dates
 * with an approved hole are skipped.
 */
export async function suggestPuttyHoles(
  db: GamesDb,
  opts: { days?: number; start?: string; runs?: number } = {},
): Promise<PuttySuggestResult> {
  const first = firstPlannableDay();
  const start = opts.start && opts.start > first ? opts.start : first;
  const days = opts.days ?? PUTTY_SCHEDULE_DAYS;
  const last = addDays(start, days - 1);
  const [rows, planned, feedback] = await Promise.all([
    db.puttyHole.findMany({
      where: { puzzleDate: { gte: start, lte: last } },
      select: { puzzleDate: true, variant: true, status: true },
    }),
    db.puttySchedule.findMany({
      where: { puzzleDate: { gte: start, lte: last }, unreviewed: false },
      select: { puzzleDate: true },
    }),
    puttyFeedback(db),
  ]);
  const settled = new Set(planned.map((p) => p.puzzleDate));
  const out: PuttySuggestResult = { created: [], short: [] };
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    if (settled.has(date)) continue;
    const mine = rows.filter((r) => r.puzzleDate === date);
    // An approved hole covers the date: the schedule step will plan it.
    if (mine.some((r) => r.status === "approved")) continue;
    const live = mine.filter((r) => r.status === "draft").length;
    const { want, lean } = suggestionPlan(feedback.get(puttyDayPlan(date).feature));
    if (live >= want) continue;
    const need = want - live;
    const found = puttyCandidates(date, {
      count: need + (lean ? 2 : 0),
      skip: mine.map((r) => r.variant),
      runs: opts.runs,
    });
    const pick = byLean(found, lean).slice(0, need);
    if (pick.length < need) out.short.push(date);
    for (const c of pick) {
      await db.puttyHole.create({ data: { id: c.id, ...holeData(c) } });
      out.created.push(c.id);
    }
  }
  return out;
}

export interface PuttyScheduleResult {
  added: Array<{ date: string; holeId: string; unreviewed: boolean }>;
  /** Dates left open (nothing approved yet): they play variant 0 if never planned. */
  open: string[];
  through: string | null;
}

/** Of a date's holes, the one closest to par for the bot (a fair hole), lowest variant on ties. */
function fairest<T extends { botMean: number; par: number; variant: number }>(
  rows: T[],
): T | undefined {
  return [...rows].sort(
    (a, b) => Math.abs(a.botMean - a.par) - Math.abs(b.botMean - b.par) || a.variant - b.variant,
  )[0];
}

/**
 * Plans unplanned days from the day after tomorrow with approved holes.
 * The day after tomorrow, the last chance to plan it, takes the fairest
 * waiting suggestion when nothing is approved (marked unreviewed). Planned
 * days never change here; rejecting a planned hole frees its day.
 */
export async function schedulePutty(
  db: GamesDb,
  opts: { days?: number; start?: string } = {},
): Promise<PuttyScheduleResult> {
  const first = firstPlannableDay();
  const start = opts.start && opts.start > first ? opts.start : first;
  const days = opts.days ?? PUTTY_SCHEDULE_DAYS;
  const last = addDays(start, days - 1);
  const [holes, planned] = await Promise.all([
    db.puttyHole.findMany({
      where: { puzzleDate: { gte: start, lte: last }, status: { in: ["draft", "approved"] } },
      select: { id: true, puzzleDate: true, variant: true, status: true, botMean: true, par: true },
    }),
    db.puttySchedule.findMany({
      where: { puzzleDate: { gte: start } },
      select: { puzzleDate: true },
    }),
  ]);
  const taken = new Set(planned.map((p) => p.puzzleDate));
  const out: PuttyScheduleResult = { added: [], open: [], through: null };
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    if (taken.has(date)) continue;
    const mine = holes.filter((h) => h.puzzleDate === date);
    let pick = fairest(mine.filter((h) => h.status === "approved"));
    let unreviewed = false;
    if (!pick && date === first) {
      pick = fairest(mine);
      unreviewed = !!pick;
    }
    if (!pick) {
      out.open.push(date);
      continue;
    }
    await db.puttySchedule.create({
      data: { puzzleDate: date, holeId: pick.id, variant: pick.variant, unreviewed },
    });
    taken.add(date);
    out.added.push({ date, holeId: pick.id, unreviewed });
  }
  const all = (
    await db.puttySchedule.findMany({
      where: { puzzleDate: { gte: start } },
      select: { puzzleDate: true },
    })
  )
    .map((p) => p.puzzleDate)
    .sort();
  out.through = all[all.length - 1] ?? null;
  return out;
}

const REASON_LABEL: Record<string, string> = Object.fromEntries(
  PUTTY_REJECT_REASONS.map((r) => [r.key, r.label]),
);
const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  PUTTY_BUG_CATEGORIES.map((c) => [c.key, c.label]),
);

/**
 * The feedback digest (markdown): how each kind of hole is reviewed, why
 * holes are rejected and every open bug report, for whoever changes the
 * generator in the engine next.
 */
export async function puttyFeedbackDigest(db: GamesDb, today = utcToday()): Promise<string> {
  const [feedback, reports, notes] = await Promise.all([
    puttyFeedback(db),
    db.puttyHoleReport.findMany({
      where: { status: "open" },
      orderBy: [{ category: "asc" }, { createdAt: "asc" }],
      include: { hole: { select: { id: true, feature: true, par: true, summary: true } } },
    }),
    db.puttyHole.findMany({
      where: { reviewNote: { not: null }, status: { in: ["rejected", "approved"] } },
      orderBy: { reviewedAt: "desc" },
      take: 40,
      select: { id: true, feature: true, status: true, rejectReason: true, reviewNote: true },
    }),
  ]);
  const lines: string[] = [`# Putty feedback — ${today}`, ""];
  lines.push("## Reviews by kind of hole", "");
  lines.push(
    "| Feature | Suggested | Approved | Rejected | Top reasons | Open bugs | Approved bot tilt | Next suggestions |",
  );
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const f of [...feedback.values()].sort((a, b) => b.rejected - a.rejected)) {
    const top = Object.entries(f.reasons)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, n]) => `${REASON_LABEL[k] ?? k} ${n}`)
      .join(", ");
    const plan = suggestionPlan(f);
    const lean = plan.lean > 0 ? ", harder" : plan.lean < 0 ? ", easier" : "";
    const tilt =
      f.approvedTilt === null
        ? "—"
        : `${f.approvedTilt >= 0 ? "+" : ""}${f.approvedTilt.toFixed(2)}`;
    lines.push(
      `| ${f.feature} | ${f.suggested} | ${f.approved} | ${f.rejected} | ${top || "—"} | ${f.openReports} | ${tilt} | ${plan.want} a day${lean} |`,
    );
  }
  lines.push("", "## Open bug reports", "");
  if (!reports.length) lines.push("None.");
  for (const r of reports) {
    const s = holeSummary(r.hole.summary);
    lines.push(
      `- **${CATEGORY_LABEL[r.category] ?? r.category}** · \`${r.hole.id}\` (${s.featureName}, par ${r.hole.par}, ${s.length} m, ${s.themeName}, ${s.weatherName}, wind ${s.windMph} mph)` +
        `${r.shot ? ` · at: ${r.shot}` : ""} — ${r.note} _(${r.reportedBy})_`,
    );
  }
  lines.push("", "## Recent review notes", "");
  if (!notes.length) lines.push("None.");
  for (const n of notes)
    lines.push(
      `- \`${n.id}\` ${n.feature} · ${n.status}${n.rejectReason ? ` (${REASON_LABEL[n.rejectReason] ?? n.rejectReason})` : ""}: ${n.reviewNote}`,
    );
  lines.push(
    "",
    "Holes are made by the engine (packages/engine/src/games/putty in atlas-game-engine). Fix the generator there, release",
    "a new engine version and bump it here: the next pipeline run re-makes every waiting hole and sends changed ones back for review.",
  );
  return lines.join("\n");
}
