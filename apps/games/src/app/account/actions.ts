"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gamesDb } from "@/lib/db";
import { signedInUserId } from "@/lib/session";

const schema = z.object({ name: z.string().trim().min(1).max(60), showOnBoards: z.boolean() });

/** Display name and whether the player's name appears on the global leaderboards (hidden: they see their own rank only). */
export async function saveAccountSettings(
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  const userId = await signedInUserId();
  if (!userId) return { ok: false, error: "Sign in first." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a display name (up to 60 characters)." };
  await gamesDb.$executeRaw`
    UPDATE public."User"
    SET "name" = ${parsed.data.name}, "hideFromLeaderboards" = ${!parsed.data.showOnBoards}, "updatedAt" = NOW()
    WHERE "id" = ${userId}`;
  revalidatePath("/account");
  return { ok: true };
}
