/**
 * Events: a stretch of days on one game with its own leaderboard. Add one to the list to run it.
 * Dates are puzzle dates (the player's local calendar), inclusive.
 */
export interface GamesEvent {
  id: string;
  title: string;
  /** The name of its badge holder on profiles. */
  badgeName: string;
  game: "putty";
  from: string;
  to: string;
  summary: string;
  rules: readonly string[];
}

export const EVENTS: readonly GamesEvent[] = [
  {
    id: "holiday-long-drive",
    title: "Holiday Long Drive Tournament",
    badgeName: "2026 Holiday Long Drive",
    game: "putty",
    from: "2026-12-22",
    to: "2026-12-29",
    summary: "Hit the longest first shot in the daily Putty.",
    rules: [
      "Play the daily Putty as usual while signed in. Nothing extra to enter.",
      "The first shot of each finished round counts, with any item. On a day of three holes, your longest of the three does.",
      "A first shot into water or out of bounds doesn't count.",
      "Your longest one of the week is your score.",
    ],
  },
];

export type EventState = "upcoming" | "live" | "ended";

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Live until the last day has ended everywhere, so it runs a day past `to` in UTC. */
export function eventState(e: GamesEvent, now = new Date()): EventState {
  if (day(now.getTime()) < e.from) return "upcoming";
  return day(now.getTime() - 86_400_000) > e.to ? "ended" : "live";
}

export const STATE_LABEL: Record<EventState, string> = {
  upcoming: "Coming soon",
  live: "Live now",
  ended: "Finished",
};

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Dec 23 – Dec 29" */
export const eventDates = (e: GamesEvent) =>
  `${SHORT.format(new Date(e.from))} – ${SHORT.format(new Date(e.to))}`;
