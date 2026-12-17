import { isoWeek, utcToday } from "../../../db/content.js";
import { DOODLE_SCHEDULE_DAYS } from "../logic.js";
import { type DoodleStatus, doodleNeedsAttention } from "./rules.js";

// What a Doodle alert says, and when it should be sent again. The ENGINE decides this; the HOST sends
// it (the study site has the email templates and the admin list, the engine does not).

const LEVEL_TEXT = {
  healthy: "healthy",
  generate: "below 120, generating more",
  warning: "below 60: please review candidates",
  critical: "below 30: critical",
} as const;

export interface DoodleAlert {
  /** The body, markdown paragraphs. */
  summary: string;
  /** First line, for logs. */
  headline: string;
  /** "HEALTHY" … "CRITICAL", for the email's subject line. */
  level: string;
  /** Stable per (environment, week or day, state). A host appends the recipient. */
  dedupeKey: string;
}

/** Null when nobody needs to be told. `labelProblems` come from scheduledLabelProblems. */
export function doodleAlert(
  status: DoodleStatus,
  opts: { envLabel: string; today?: string; labelProblems?: string[] },
): DoodleAlert | null {
  const labelProblems = opts.labelProblems ?? [];
  if (!doodleNeedsAttention(status) && !labelProblems.length) return null;
  const today = opts.today ?? utcToday();
  const urgent = status.level === "critical" || status.daysAhead < 3;
  const state = `${status.level}:${status.pending > 0 ? "review" : "noreview"}:${status.daysAhead < DOODLE_SCHEDULE_DAYS ? "short" : "ok"}${labelProblems.length ? ":labels" : ""}`;
  const lines: string[] = [];
  if (labelProblems.length)
    lines.push(
      `**Scheduled puzzle labels run off the board** (fix the source; for a day nobody has played yet, deleting its DoodleSchedule row lets the next run plan another):\n\n${labelProblems.map((p) => `- ${p}`).join("\n")}`,
    );
  if (status.pending > 0)
    lines.push(
      `**${status.pending} new candidate${status.pending === 1 ? " is" : "s are"} ready for review.**`,
    );
  lines.push(
    `Reserve: **${status.reserve}** approved, unused (easy ${status.reserveByDifficulty.easy} · medium ${status.reserveByDifficulty.medium} · hard ${status.reserveByDifficulty.hard}) — ${LEVEL_TEXT[status.level]}.`,
  );
  lines.push(
    status.daysAhead >= DOODLE_SCHEDULE_DAYS
      ? `Schedule: planned ${status.daysAhead} days ahead.`
      : `Schedule: only **${status.daysAhead}** day${status.daysAhead === 1 ? "" : "s"} planned ahead (target ${DOODLE_SCHEDULE_DAYS}).`,
  );
  return {
    summary: lines.join("\n\n"),
    headline: lines[0] ?? "",
    level: status.level.toUpperCase(),
    dedupeKey: `doodle-alert:${opts.envLabel}:${urgent ? today : isoWeek(today)}:${state}`,
  };
}
