import { type GuestStart, guestServerRound } from "@stoutalligator/engine/db";

import { gamesDb } from "./db";

/**
 * The practice round and pass for a visitor, made only while rendering a page (never a client-callable
 * action), so a pass for a chosen earlier day is handed out only to Games Premium players.
 */
export async function guestRound(
  game: string,
  day?: string,
): Promise<{ start: GuestStart; pass: string } | null> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  return guestServerRound(gamesDb, secret, game, day);
}
