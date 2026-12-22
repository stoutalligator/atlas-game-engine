import { gamesEntitlement, playMarks } from "@stoutalligator/engine/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { type ProfileUser, ProfileView } from "@/components/ProfileView";
import { countingBadges, eventBadges, finishedPlays, playBadges } from "@/lib/badges";
import { gamesDb } from "@/lib/db";
import { signedInUserId } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your profile | ATLAS Games" };

export default async function AccountPage() {
  const userId = await signedInUserId();
  if (!userId) redirect("/login?next=/account");
  const [rows, entitlement, marks, events, done] = await Promise.all([
    gamesDb.$queryRaw<ProfileUser[]>`
      SELECT "name", "email", "hideFromLeaderboards" AS "hide", "avatarColor" AS "color", "createdAt" AS "since"
      FROM public."User" WHERE "id" = ${userId} LIMIT 1`,
    gamesEntitlement(gamesDb, userId),
    playMarks(gamesDb, userId),
    eventBadges(userId),
    finishedPlays(userId),
  ]);
  const me = rows[0];
  if (!me) redirect("/login");
  return (
    <ProfileView
      userId={userId}
      me={me}
      entitlement={entitlement}
      marks={marks}
      badges={{ events, counting: countingBadges(done), play: playBadges(done) }}
    />
  );
}
