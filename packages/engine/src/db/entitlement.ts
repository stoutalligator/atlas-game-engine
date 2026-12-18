import type { GamesDb } from "./client.js";

// Games Premium: who may switch packs and play earlier days. One rule for every site (the games site and,
// through a wrapper, the study site). Atlas has no premium games: this is only for what the games site adds.
//
// Premium is: staff (an admin or professor), an active Games Pass (bought or given), or an active paid exam
// or course pass. The study site's tables are in the "public" schema, which the engine's client does not
// own, so they are read with qualified raw SQL.

export type GamesPremiumSource = "admin" | "professor" | "pass" | "exam";

export interface GamesPremiumStatus {
  premium: boolean;
  source: GamesPremiumSource | null;
  /** The Games Pass's end when that is the source (null = open-ended). */
  expiresAt: Date | null;
}

const NO: GamesPremiumStatus = { premium: false, source: null, expiresAt: null };

export async function gamesEntitlement(
  db: GamesDb,
  userId: string,
  now = new Date(),
): Promise<GamesPremiumStatus> {
  if (!userId) return NO;
  const users = await db.$queryRaw<{ role: string }[]>`
    SELECT "role"::text AS "role" FROM public."User" WHERE "id" = ${userId} LIMIT 1`;
  const role = users[0]?.role;
  if (!role) return NO;
  if (role === "ADMIN") return { premium: true, source: "admin", expiresAt: null };
  if (role === "PROFESSOR") return { premium: true, source: "professor", expiresAt: null };

  const pass = await db.gamesPass.findUnique({ where: { userId }, select: { expiresAt: true } });
  if (pass && (pass.expiresAt === null || pass.expiresAt > now)) {
    return { premium: true, source: "pass", expiresAt: pass.expiresAt };
  }
  const exam = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM public."UserExamAccess"
    WHERE "userId" = ${userId} AND "tier"::text = 'PREMIUM' AND "startsAt" <= ${now}
      AND ("expiresAt" IS NULL OR "expiresAt" > ${now})
    LIMIT 1`;
  if (exam.length > 0) return { premium: true, source: "exam", expiresAt: null };
  return NO;
}
