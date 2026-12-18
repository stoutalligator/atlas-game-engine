import { isoWeek, utcToday } from "../../../db/content.js";
import { BOX_PLOT_INVENTORY, BOX_PLOT_SCHEDULE_DAYS, BOX_PLOT_WEEK } from "../schedule.js";
import { type BoxPlotStatus, boxPlotNeedsAttention } from "./rules.js";

// What a Box Plot alert says, and when it should be sent again. The ENGINE decides this; the HOST sends
// it (the study site has the email templates and the admin list, the engine does not).

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 40 · Tue 52 · Wed 3 · …": approved, unused boards per weekday, Monday first. */
export function reserveLine(s: BoxPlotStatus): string {
  return [1, 2, 3, 4, 5, 6, 0]
    .map((d) => `${WEEKDAYS[d]} ${s.reserveByWeekday[d] ?? 0}`)
    .join(" · ");
}

/** The thinnest weekdays, with what they want: "Wed (Shaped, easier): 3". */
export function thinWeekdays(s: BoxPlotStatus): string[] {
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((d) => (s.reserveByWeekday[d] ?? 0) < BOX_PLOT_INVENTORY.generate)
    .map((d) => `${WEEKDAYS[d]} (${BOX_PLOT_WEEK[d].label}): ${s.reserveByWeekday[d] ?? 0}`);
}

const LEVEL_TEXT = {
  healthy: "healthy",
  generate: `a weekday has under ${BOX_PLOT_INVENTORY.healthy} weeks left`,
  warning: `a weekday has under ${BOX_PLOT_INVENTORY.generate} weeks left: please review or draw more`,
  critical: `a weekday has under ${BOX_PLOT_INVENTORY.critical} weeks left: critical`,
} as const;

export interface BoxPlotAlert {
  /** The body, markdown paragraphs. */
  summary: string;
  /** First line, for logs. */
  headline: string;
  /** "HEALTHY" … "CRITICAL", for the email's subject line. */
  level: string;
  /** Stable per (environment, week or day, state). A host appends the recipient. */
  dedupeKey: string;
}

/** Null when nobody needs to be told. */
export function boxPlotAlert(
  status: BoxPlotStatus,
  opts: { envLabel: string; today?: string },
): BoxPlotAlert | null {
  if (!boxPlotNeedsAttention(status)) return null;
  const today = opts.today ?? utcToday();
  const urgent = status.level === "critical" || status.daysAhead < 3;
  const state = `${status.level}:${status.pending > 0 ? "review" : "noreview"}:${status.daysAhead < BOX_PLOT_SCHEDULE_DAYS ? "short" : "ok"}`;
  const lines: string[] = [];
  if (status.pending > 0)
    lines.push(
      `**${status.pending} new board${status.pending === 1 ? " is" : "s are"} ready for review.**`,
    );
  lines.push(
    `Reserve (approved, unused) by weekday: ${reserveLine(status)} — ${LEVEL_TEXT[status.level]}.`,
  );
  const thin = thinWeekdays(status);
  if (thin.length) lines.push(`Running thin: ${thin.join("; ")}.`);
  lines.push(
    status.daysAhead >= BOX_PLOT_SCHEDULE_DAYS
      ? `Schedule: planned ${status.daysAhead} days ahead.`
      : `Schedule: only **${status.daysAhead}** day${status.daysAhead === 1 ? "" : "s"} planned ahead (target ${BOX_PLOT_SCHEDULE_DAYS}); unplanned days play the built-in library.`,
  );
  return {
    summary: lines.join("\n\n"),
    headline: lines[0] ?? "",
    level: status.level.toUpperCase(),
    dedupeKey: `box-plot-alert:${opts.envLabel}:${urgent ? today : isoWeek(today)}:${state}`,
  };
}
