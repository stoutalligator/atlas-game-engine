import { GAME_CATALOG, GameIcon } from "@stoutalligator/engine/catalog";
import { type GamesPremiumStatus, longestStreak } from "@stoutalligator/engine/db";
import Link from "next/link";

import { gameAccent } from "@/lib/siteArt";
import { AccountForm } from "./AccountForm";
import { Avatar } from "./Avatar";
import { CheckIcon, FlameIcon, LockIcon, SparkIcon, TrophyIcon } from "./Icons";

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

const PREMIUM_PERKS = [
  "Every pack, not just the current one",
  "Replay the last 14 days of any game",
  "Today's games, leaderboards and saved progress",
];

export interface ProfileUser {
  name: string | null;
  email: string | null;
  hide: boolean;
  color: string | null;
  since: Date;
}

/** The profile: identity, play summary, access level, badges (placeholder) and settings. */
export function ProfileView({
  userId,
  me,
  entitlement,
  marks,
}: {
  userId: string;
  me: ProfileUser;
  entitlement: GamesPremiumStatus;
  marks: Record<string, Record<string, string>>;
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

      <div className="g-profile-grid">
        <section className="g-card-panel" aria-labelledby="access-heading">
          <header className="g-panel-head">
            <h2 id="access-heading">Access</h2>
            <span className={`g-tier g-tier-sm ${entitlement.premium ? "g-tier-premium" : ""}`}>
              {access.level}
            </span>
          </header>
          <p className="g-panel-lede">{access.detail}</p>
          <ul className="g-perks">
            {PREMIUM_PERKS.map((perk, i) => {
              const included = entitlement.premium || i === PREMIUM_PERKS.length - 1;
              return (
                <li key={perk} data-included={included}>
                  {included ? <CheckIcon /> : <LockIcon />}
                  <span>{perk}</span>
                  <span className="g-sr">{included ? "(included)" : "(with Games Premium)"}</span>
                </li>
              );
            })}
          </ul>
          {!entitlement.premium && (
            <Link href="/premium" className="g-btn g-btn-primary">
              <SparkIcon /> Get the Games Pass
            </Link>
          )}
        </section>

        <section className="g-card-panel" aria-labelledby="badges-heading">
          <header className="g-panel-head">
            <h2 id="badges-heading">Badges</h2>
            <span className="g-chip g-chip-muted">Coming soon</span>
          </header>
          <p className="g-panel-lede">
            Badges are on the way. You&apos;ll earn them by playing, and they&apos;ll show here.
          </p>
          <ul className="g-badges" aria-label="Badge slots, none earned yet">
            {Array.from({ length: 6 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder slots
              <li key={i} className="g-badge-slot">
                <LockIcon />
              </li>
            ))}
          </ul>
        </section>
      </div>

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
