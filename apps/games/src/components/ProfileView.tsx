import { GAME_CATALOG, GameIcon } from "@stoutalligator/engine/catalog";
import { type GamesPremiumStatus, longestStreak } from "@stoutalligator/engine/db";
import Link from "next/link";

import { type Badge, type EventBadge, TIERS, type TieredBadge } from "@/lib/badges";
import { gameAccent } from "@/lib/siteArt";
import { AccountForm } from "./AccountForm";
import { Avatar } from "./Avatar";
import { BadgeArt } from "./BadgeArt";
import { CheckIcon, FlameIcon, SparkIcon, TrophyIcon } from "./Icons";

const DATE = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** The access level in words: what it is, where it comes from, and until when. */
function accessOf(e: GamesPremiumStatus): { level: string; detail: string } {
  switch (e.source) {
    case "admin":
    case "professor":
      return { level: "Games Premium", detail: "Included with your ATLAS staff account." };
    case "pass":
      return {
        level: "Games Premium",
        detail: e.expiresAt
          ? `Games Pass, active until ${DATE.format(e.expiresAt)}.`
          : "Games Pass, no end date.",
      };
    case "exam":
      return {
        level: "Games Premium",
        detail: "Included with your active ATLAS exam or course pass.",
      };
    default:
      return { level: "Free", detail: "Today's games in the current pack, every day." };
  }
}

/** Finished games, days played, best streak and favourite game, from the account's play marks. */
function playSummary(marks: Record<string, Record<string, string>>) {
  let finished = 0;
  const days = new Set<string>();
  let favourite: { id: string; count: number } | null = null;
  for (const [game, byDay] of Object.entries(marks)) {
    let count = 0;
    for (const [day, mark] of Object.entries(byDay)) {
      if (mark === "p") continue;
      count++;
      days.add(day);
    }
    finished += count;
    if (count > 0 && (!favourite || count > favourite.count)) favourite = { id: game, count };
  }
  return { finished, days: days.size, streak: longestStreak(days), favourite };
}

export interface ProfileUser {
  name: string | null;
  email: string | null;
  hide: boolean;
  color: string | null;
  since: Date;
}

/** The profile: identity, play summary, access level, badges and settings. */
export function ProfileView({
  userId,
  me,
  entitlement,
  marks,
  badges,
}: {
  userId: string;
  me: ProfileUser;
  entitlement: GamesPremiumStatus;
  marks: Record<string, Record<string, string>>;
  badges: { events: EventBadge[]; counting: TieredBadge[]; play: Badge[] };
}) {
  const name = me.name?.trim() || me.email?.split("@")[0] || "Player";
  const access = accessOf(entitlement);
  const play = playSummary(marks);
  const favourite = play.favourite
    ? GAME_CATALOG.find((g) => g.id === play.favourite?.id)
    : undefined;

  return (
    <div className="g-profile">
      <section className="g-profile-hero" aria-labelledby="profile-name">
        <Avatar name={name} color={me.color} seed={userId} size="lg" />
        <div className="g-profile-id">
          <div className="g-eyebrow">Your profile</div>
          <h1 id="profile-name" className="g-profile-name">
            {name}
          </h1>
          <p className="g-profile-meta">
            {me.email && <span>{me.email}</span>}
            <span>Playing since {MONTH.format(me.since)}</span>
          </p>
        </div>
        <span className={`g-tier ${entitlement.premium ? "g-tier-premium" : ""}`}>
          {entitlement.premium ? <SparkIcon /> : null}
          {access.level}
        </span>
      </section>

      <section className="g-stats" aria-label="Your play">
        <div className="g-stat">
          <TrophyIcon className="g-stat-icon" />
          <span className="g-stat-value">{play.finished}</span>
          <span className="g-stat-label">Games finished</span>
        </div>
        <div className="g-stat">
          <CheckIcon className="g-stat-icon" />
          <span className="g-stat-value">{play.days}</span>
          <span className="g-stat-label">Days played</span>
        </div>
        <div className="g-stat">
          <FlameIcon className="g-stat-icon" />
          <span className="g-stat-value">{play.streak}</span>
          <span className="g-stat-label">Best streak (days)</span>
        </div>
        <div className="g-stat">
          {favourite ? (
            <span
              className="g-stat-game"
              style={{ "--accent": gameAccent(favourite.id) } as React.CSSProperties}
            >
              <GameIcon game={favourite.id} />
            </span>
          ) : (
            <SparkIcon className="g-stat-icon" />
          )}
          <span className="g-stat-value g-stat-value-text">{favourite?.title ?? "None yet"}</span>
          <span className="g-stat-label">Most played</span>
        </div>
      </section>

      <section className="g-card-panel g-access" aria-labelledby="access-heading">
        <h2 id="access-heading">Access</h2>
        <span className={`g-tier g-tier-sm ${entitlement.premium ? "g-tier-premium" : ""}`}>
          {access.level}
        </span>
        <p>{access.detail}</p>
        {!entitlement.premium && (
          <Link href="/premium" className="g-btn g-btn-primary g-btn-small">
            <SparkIcon /> Get the Games Pass
          </Link>
        )}
      </section>

      <section className="g-card-panel" aria-labelledby="badges-heading">
        <header className="g-panel-head">
          <h2 id="badges-heading">Badges</h2>
        </header>
        <h3 className="g-badge-group">Event badges</h3>
        <ul className="g-badges g-badges-boxed">
          {badges.events.map((b) => (
            <li key={b.id}>
              <BadgeArt {...b} />
              <strong>{b.name}</strong>
              <span>{b.status}</span>
            </li>
          ))}
        </ul>
        <h3 className="g-badge-group">Counting badges</h3>
        <ul className="g-badges g-badges-boxed">
          {badges.counting.map((b) => (
            <li key={b.id}>
              <BadgeArt {...b} />
              <strong>{b.name}</strong>
              <span>{b.tier ? TIERS[b.tier - 1] : "Locked"}</span>
              <progress className="g-tier-bar" max={100} value={b.progress} aria-label={b.name} />
              <span>{b.label}</span>
            </li>
          ))}
        </ul>
        <h3 className="g-badge-group">Play badges</h3>
        <ul className="g-badges g-badges-boxed">
          {badges.play.map((b) => (
            <li key={b.id}>
              <BadgeArt {...b} />
              <strong>{b.name}</strong>
              <span>{b.earned ? "Earned" : b.how}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="g-card-panel" aria-labelledby="settings-heading">
        <header className="g-panel-head">
          <h2 id="settings-heading">Settings</h2>
        </header>
        <AccountForm name={me.name ?? ""} showOnBoards={!me.hide} color={me.color} seed={userId} />
        <p className="g-panel-foot">
          Your email and password are managed on the{" "}
          <a href="https://study-atlas.com/profile">ATLAS study site</a>. One account works on both.
        </p>
      </section>
    </div>
  );
}
