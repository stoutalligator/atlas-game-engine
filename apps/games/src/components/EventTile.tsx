import Image from "next/image";
import Link from "next/link";

import { type GamesEvent, STATE_LABEL, eventDates, eventState } from "@/lib/events";
import { gameArt } from "@/lib/siteArt";

/** An event on the home page. Like a game tile, the whole thing is the button. */
export function EventTile({ event }: { event: GamesEvent }) {
  const art = gameArt(event.game);
  const state = eventState(event);
  return (
    <Link href="/events" className="g-card g-event-tile">
      <span className="g-event-art">
        {art && <Image src={art.src} alt="" fill sizes="(max-width: 700px) 100vw, 320px" />}
      </span>
      <span className="g-event-body">
        <span className={`g-chip ${state === "live" ? "g-chip-next" : "g-chip-muted"}`}>
          {STATE_LABEL[state]}
        </span>
        <span className="g-event-title">{event.title}</span>
        <span className="g-event-summary">{event.summary}</span>
        <span className="g-event-dates">{eventDates(event)} · Prizes are badges only, no cash value</span>
      </span>
    </Link>
  );
}
