"use server";

import type { BlackSwanDay, DoodleDay, DoodleResult } from "@stoutalligator/engine";
import {
  type GuestStart,
  guestRoundKey,
  guestServerRound,
  isGuestPass,
  practiceDoodleDay,
  practiceDoodleScore,
  practiceOutlierCheck,
  practiceOutlierLock,
  practiceOutlierOpen,
  practiceOutlierRound,
} from "@stoutalligator/engine/db";
import type { BlackSwanSlotResult, GuessMatch } from "@stoutalligator/engine/server";

import { gamesDb } from "@/lib/db";

// A visitor's one practice round of Doodle or Outlier: scored on the server, never saved. Every call needs
// a pass signed for exactly that round (made by the page), so it cannot be used to fish for other days.

const secret = () => {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET is not set");
  return s;
};
const mayPlay = (round: string, pass?: string) => isGuestPass(secret(), pass, round);
const doodleRound = (date: string) => `doodle:${date}`;
const outlierRound = (ids: string[]) => `black-swan:${Array.isArray(ids) ? ids.join(",") : ""}`;

/** The round and pass for a guest, or null when the game has no content. */
export async function guestRound(
  game: string,
): Promise<{ start: GuestStart; pass: string } | null> {
  return guestServerRound(gamesDb, secret(), game);
}
export { guestRoundKey };

export async function guestLoadDoodle(date: string, pass?: string): Promise<DoodleDay | null> {
  return mayPlay(doodleRound(date), pass) ? practiceDoodleDay(gamesDb, date) : null;
}
export async function guestSubmitDoodle(
  date: string,
  puzzleId: string,
  strokes: unknown,
  pass?: string,
): Promise<DoodleResult | null> {
  return mayPlay(doodleRound(date), pass)
    ? practiceDoodleScore(gamesDb, date, puzzleId, strokes)
    : null;
}

export async function guestLoadOutlier(
  ids: string[],
  date: string,
  pass?: string,
): Promise<BlackSwanDay | null> {
  return mayPlay(outlierRound(ids), pass) ? practiceOutlierRound(gamesDb, ids, date) : null;
}
export async function guestOpenOutlier(
  ids: string[],
  pass?: string,
): Promise<{ remainingMs: number } | null> {
  return mayPlay(outlierRound(ids), pass) ? practiceOutlierOpen() : null;
}
export async function guestCheckOutlier(
  ids: string[],
  slot: number,
  input: string,
  pass?: string,
): Promise<GuessMatch | null> {
  return mayPlay(outlierRound(ids), pass) ? practiceOutlierCheck(gamesDb, ids, slot, input) : null;
}
export async function guestLockOutlier(
  ids: string[],
  slot: number,
  label: string | null,
  input: string,
  pass?: string,
): Promise<BlackSwanSlotResult | null> {
  return mayPlay(outlierRound(ids), pass)
    ? practiceOutlierLock(gamesDb, ids, slot, label, input)
    : null;
}
