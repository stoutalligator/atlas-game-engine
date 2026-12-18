// Pure rules for steering Putty suggestions by review feedback (no database or email, so it tests alone).

/** What reviews say about one kind of hole (an engine HoleFeature). */
export interface PuttyFeatureFeedback {
  feature: string;
  suggested: number;
  approved: number;
  rejected: number;
  reasons: Record<string, number>;
  openReports: number;
  /** Mean of (bot mean − par) over approved holes: + harder, − easier. */
  approvedTilt: number | null;
}

/**
 * How many holes to suggest for a date of this feature, and which way to lean:
 * +1 prefers holes the bot finds harder, −1 easier.
 */
export function suggestionPlan(f: PuttyFeatureFeedback | undefined): {
  want: number;
  lean: -1 | 0 | 1;
} {
  if (!f) return { want: 2, lean: 0 };
  const reviewed = f.approved + f.rejected;
  const rejectRate = reviewed ? f.rejected / reviewed : 0;
  const want = reviewed >= 3 && rejectRate > 0.4 ? 3 : 2;
  const easy = f.reasons.too_easy ?? 0;
  const hard = f.reasons.too_hard ?? 0;
  const lean = easy >= hard + 2 ? 1 : hard >= easy + 2 ? -1 : 0;
  return { want, lean };
}
