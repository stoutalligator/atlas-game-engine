import { puttyLongDriveLeaderboard } from "@stoutalligator/engine/db";
import type { Metadata } from "next";
import Link from "next/link";

import { BadgeArt } from "@/components/BadgeArt";
import { LeaderboardView } from "@/components/Leaderboard";
import { EVENT_AWARDS } from "@/lib/badges";
import { gamesDb } from "@/lib/db";
import { EVENTS, type GamesEvent, STATE_LABEL, eventDates, eventState } from "@/lib/events";
import { signedInUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Events | ATLAS Games",
  description: "Limited-time tournaments on the daily puzzles.",
};

/** The event's board, or null if it can't be read right now. */
async function boardFor(event: GamesEvent, viewer: string) {
  try {
    const audience = { view: "global" as const, circle: viewer ? [viewer] : [] };
    return await puttyLongDriveLeaderboard(gamesDb, event, viewer, audience);
  } catch (err) {
    console.error("event leaderboard", err);
    return null;
  }
}

export default async function EventsPage() {
  const viewer = (await signedInUserId()) ?? "";
  const events = await Promise.all(
    EVENTS.map(async (event) => {
      const state = eventState(event);
      return { event, state, board: state === "upcoming" ? null : await boardFor(event, viewer) };
    }),
  );

  return (
    <>
      <header>
        <h1 className="g-page-title">Events</h1>
        <p className="g-page-lede">Limited-time tournaments on the daily puzzles.</p>
      </header>

      {events.map(({ event, state, board }) => (
        <section key={event.id} className="g-section g-event" aria-labelledby={event.id}>
          <div className="g-card-panel">
            <header className="g-panel-head">
              <h2 id={event.id}>{event.title}</h2>
              <span className={`g-chip ${state === "live" ? "g-chip-next" : "g-chip-muted"}`}>
                {STATE_LABEL[state]}
              </span>
            </header>
            <p className="g-panel-lede">
              {eventDates(event)}. {event.summary}
            </p>
            <ul className="g-rule-list">
              {event.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <h3 className="g-badge-group">Prizes</h3>
            <ul className="g-badges">
              {EVENT_AWARDS.map((a) => (
                <li key={a.name}>
                  <BadgeArt icon={a.icon} tone={a.tone} ribbon={event.from.slice(0, 4)} />
                  <strong>{a.name}</strong>
                  <span>{a.place}</span>
                </li>
              ))}
            </ul>
            {/* PENDING ATTORNEY REVIEW (Dec 2026): prize and odds wording, kept in line with the Terms. */}
            <p className="g-panel-foot">
              Prizes are achievement badges shown on your ATLAS profile. They have no cash value and aren&apos;t
              money, gift cards or goods. No purchase or separate entry is needed, and a Games Pass doesn&apos;t
              change your puzzle, items, score or chances. See the{" "}
              <a href="https://study-atlas.com/terms">Terms of Use</a>.
            </p>
            {state !== "ended" && (
              <Link href={`/play/${event.game}`} className="g-btn g-btn-primary">
                Play today&apos;s Putty
              </Link>
            )}
            {!viewer && (
              <p className="g-panel-foot">
                <Link href="/login?next=/events">Sign in</Link> or{" "}
                <Link href="/signup">make a free account</Link> to be ranked.
              </p>
            )}
          </div>
          {board ? (
            <LeaderboardView data={board} signedIn={!!viewer} title="Longest drives" />
          ) : (
            <p className="g-card-panel">
              {state === "upcoming"
                ? "The leaderboard opens when the tournament starts."
                : "The leaderboard isn't available right now."}
            </p>
          )}
        </section>
      ))}
    </>
  );
}
