// Putty review vocabulary: pure constants with no database, safe for browser code.

export const PUTTY_HOLE_STATUSES = ["draft", "approved", "rejected", "retired"] as const;

/** Rejection reasons offered in the review queue. They steer the next suggestions. */
export const PUTTY_REJECT_REASONS = [
  { key: "too_easy", label: "Too easy" },
  { key: "too_hard", label: "Too hard" },
  { key: "unfair", label: "Unfair luck (bounces, hidden hazards)" },
  { key: "boring", label: "Boring layout" },
  { key: "looks_wrong", label: "Looks wrong" },
  { key: "too_similar", label: "Too similar to a recent hole" },
  { key: "bug", label: "Bug (see report)" },
  { key: "other", label: "Other" },
] as const;
export type PuttyRejectReason = (typeof PUTTY_REJECT_REASONS)[number]["key"];
export const isPuttyRejectReason = (v: string): v is PuttyRejectReason =>
  PUTTY_REJECT_REASONS.some((r) => r.key === v);

/** Bug report categories. */
export const PUTTY_BUG_CATEGORIES = [
  { key: "physics", label: "Physics (a shot did something impossible)" },
  { key: "controls", label: "Controls (a gesture didn't do what I meant)" },
  { key: "visuals", label: "Visuals (drawing, camera, map)" },
  { key: "layout", label: "Layout (tee, pin, hazards, out of bounds)" },
  { key: "difficulty", label: "Difficulty (par feels wrong)" },
  { key: "other", label: "Other" },
] as const;
export type PuttyBugCategory = (typeof PUTTY_BUG_CATEGORIES)[number]["key"];
export const isPuttyBugCategory = (v: string): v is PuttyBugCategory =>
  PUTTY_BUG_CATEGORIES.some((c) => c.key === v);
