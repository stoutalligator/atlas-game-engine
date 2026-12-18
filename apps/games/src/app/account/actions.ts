"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { AVATAR_COLOR_NAMES } from "@/lib/avatar";
import { gamesDb } from "@/lib/db";
import { signedInUserId } from "@/lib/session";

const schema = z.object({
  name: z.string().trim().min(1).max(60),
  showOnBoards: z.boolean(),
  avatarColor: z.enum(AVATAR_COLOR_NAMES as [string, ...string[]]).nullable(),
});

/**
 * Display name, avatar colour (shared with the study site) and whether the player's name appears on the
 * global leaderboards (hidden: they see their own rank only).
 */
export async function saveAccountSettings(
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  const userId = await signedInUserId();
  if (!userId) return { ok: false, error: "Sign in first." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a display name (up to 60 characters)." };
  const { name, showOnBoards, avatarColor } = parsed.data;
  await gamesDb.$executeRaw`
    UPDATE public."User"
    SET "name" = ${name}, "hideFromLeaderboards" = ${!showOnBoards}, "avatarColor" = ${avatarColor},
        "updatedAt" = NOW()
    WHERE "id" = ${userId}`;
  revalidatePath("/account");
  return { ok: true };
}
