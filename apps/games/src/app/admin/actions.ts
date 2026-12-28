"use server";

import {
  BOX_PLOT_REJECT_REASONS,
  DOODLE_REJECT_REASONS,
  PUTTY_REJECT_REASONS,
} from "@stoutalligator/engine/db";
import { revalidatePath } from "next/cache";

import { isReviewGame, requireAdmin } from "@/lib/admin";
import { gamesDb } from "@/lib/db";

// Approving or rejecting a draft. Only an ADMIN session may call these (checked on every call). Only drafts
// can be approved or rejected here, so a scheduled or already-reviewed row is never flipped by accident.

const REASONS = {
  putty: PUTTY_REJECT_REASONS,
  "box-plot": BOX_PLOT_REJECT_REASONS,
  doodle: DOODLE_REJECT_REASONS,
} as const;

export async function reviewDraft(input: {
  game: string;
  id: string;
  decision: "approve" | "reject";
  reason?: string;
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdmin();
  const { game, id, decision } = input;
  if (!isReviewGame(game) || typeof id !== "string" || !id)
    return { ok: false, error: "Unknown item." };
  if (decision !== "approve" && decision !== "reject")
    return { ok: false, error: "Unknown decision." };
  const note = (input.note ?? "").trim().slice(0, 500) || null;
  let rejectReason: string | null = null;
  if (decision === "reject") {
    rejectReason = input.reason ?? "";
    if (!REASONS[game].some((r) => r.key === rejectReason))
      return { ok: false, error: "Pick a reason." };
  }
  const now = new Date();
  const data = {
    status: decision === "approve" ? "approved" : "rejected",
    rejectReason,
    reviewNote: note,
    reviewedBy: admin.name,
    reviewedAt: now,
  };
  const where = { id, status: "draft" };
  let count = 0;
  if (game === "putty") count = (await gamesDb.puttyHole.updateMany({ where, data })).count;
  else if (game === "box-plot")
    count = (
      await gamesDb.boxPlotVariant.updateMany({
        where,
        data: { ...data, approvedAt: decision === "approve" ? now : null },
      })
    ).count;
  else
    count = (
      await gamesDb.doodleVariant.updateMany({
        where,
        data: { ...data, approvedAt: decision === "approve" ? now : null },
      })
    ).count;
  if (count === 0) return { ok: false, error: "That one is no longer a draft." };
  revalidatePath("/admin");
  revalidatePath(`/admin/${game}`);
  return { ok: true };
}

/** Approves every draft among a day's three Putty holes at once, after playing them as a course. */
export async function approvePuttyCourse(
  ids: readonly string[],
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdmin();
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 3 ||
    ids.some((i) => typeof i !== "string")
  )
    return { ok: false, error: "Unknown holes." };
  const { count } = await gamesDb.puttyHole.updateMany({
    where: { id: { in: [...ids] }, status: "draft" },
    data: {
      status: "approved",
      rejectReason: null,
      reviewNote: (note ?? "").trim().slice(0, 500) || null,
      reviewedBy: admin.name,
      reviewedAt: new Date(),
    },
  });
  if (count === 0) return { ok: false, error: "None of these is still a draft." };
  revalidatePath("/admin");
  revalidatePath("/admin/putty");
  return { ok: true };
}

/** A draft Doodle's puzzle for the admin's preview (the answer is part of it only after submitting). */
export async function adminDoodlePuzzle(variantId: string) {
  await requireAdmin();
  const { doodleVariant } = await import("@stoutalligator/engine/db");
  const { buildDoodlePuzzle } = await import("@stoutalligator/engine/server");
  const found = await doodleVariant(gamesDb, variantId);
  return found ? buildDoodlePuzzle(found.source, found.variant) : null;
}

/** Scores a preview drawing like a real submission; saves nothing. */
export async function adminDoodleScore(variantId: string, strokes: unknown) {
  await requireAdmin();
  const { doodleVariant } = await import("@stoutalligator/engine/db");
  const { buildDoodlePuzzle, doodleCredit, doodleReference, hasInk, parseStrokes, scoreDoodle } =
    await import("@stoutalligator/engine/server");
  const found = await doodleVariant(gamesDb, variantId);
  if (!found) return null;
  const puzzle = buildDoodlePuzzle(found.source, found.variant);
  const parsed = parseStrokes(strokes, puzzle.width, puzzle.height);
  if (!parsed || !hasInk(parsed, puzzle.region)) return null;
  const reference = doodleReference(found.source, found.variant);
  const scored = scoreDoodle(reference, parsed, puzzle.region, puzzle.width, puzzle.height);
  return { ...scored, strokes: parsed, reference, credit: doodleCredit(found.source) };
}
