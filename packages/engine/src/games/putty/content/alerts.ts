// What a Putty alert says, and when it should be sent again. The ENGINE decides this; the
// HOST sends it (the study site has the email templates and the admin list, the engine does
// not). The study site's old sendPuttyAlerts did both and so could not move as it was.

import { PUTTY_SCHEDULE_DAYS } from "../schedule.js";
import { type PuttyStatus, puttyNeedsAttention, utcToday } from "./rules.js";

export interface PuttyAlert {
  /** The body, markdown paragraphs. */
  summary: string;
  /** First line, for logs. */
  headline: string;
  /**
   * Stable per (environment, week or day, state): at most weekly per state, daily when
   * urgent. A host appends the recipient and passes it to its mailer as the dedupe key.
   */
  dedupeKey: string;
}

/** Null when nobody needs to be told. */
export function puttyAlert(
  status: PuttyStatus,
  opts: { envLabel: string; today?: string },
): PuttyAlert | null {
  if (!puttyNeedsAttention(status)) return null;
  const today = opts.today ?? utcToday();
  const urgent = status.daysAhead < 3;
  const state = `${status.pending > 0 ? "review" : "noreview"}:${status.openReports > 0 ? "bugs" : "nobugs"}:${urgent ? "short" : "ok"}`;
  const lines: string[] = [];
  if (status.pending > 0)
    lines.push(
      `**${status.pending} suggested hole${status.pending === 1 ? " is" : "s are"} ready to play and review.**`,
    );
  if (status.openReports > 0)
    lines.push(
      `${status.openReports} bug report${status.openReports === 1 ? " is" : "s are"} open.`,
    );
  lines.push(
    `Schedule: ${status.daysAhead} day${status.daysAhead === 1 ? "" : "s"} planned ahead (target ${PUTTY_SCHEDULE_DAYS})` +
      `${status.unreviewedAhead ? `; ${status.unreviewedAhead} planned without a review` : ""}.`,
  );
  return {
    summary: lines.join("\n\n"),
    headline: lines[0] ?? "",
    dedupeKey: `putty-alert:${opts.envLabel}:${urgent ? today : isoWeek(today)}:${state}`,
  };
}

function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((d.getTime() - firstThursday.getTime()) / 86_400_000 -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7,
    );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
