import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountForm } from "@/components/AccountForm";
import { gamesDb } from "@/lib/db";
import { isPremium } from "@/lib/games";
import { signedInUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const userId = await signedInUserId();
  if (!userId) redirect("/login?next=/account");
  const rows = await gamesDb.$queryRaw<
    { name: string | null; email: string | null; hide: boolean }[]
  >`
    SELECT "name", "email", "hideFromLeaderboards" AS "hide" FROM public."User" WHERE "id" = ${userId} LIMIT 1`;
  const me = rows[0];
  if (!me) redirect("/login");
  const premium = await isPremium();
  return (
    <>
      <h1>Your account</h1>
      <p className="muted">
        {me.email} · {premium ? "Games Premium" : <Link href="/premium">Get the Games Pass</Link>}
      </p>
      <AccountForm name={me.name ?? ""} showOnBoards={!me.hide} />
    </>
  );
}
