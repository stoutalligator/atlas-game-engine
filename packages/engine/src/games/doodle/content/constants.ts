// Doodle review vocabulary: pure constants with no database, safe for browser code.

/** Rejection reasons offered in the review queue. */
export const DOODLE_REJECT_REASONS = [
  { key: "too_easy", label: "Too easy" },
  { key: "too_obvious", label: "Too obvious (a ruler would do)" },
  { key: "not_recognizable", label: "Not recognizable to most players" },
  { key: "too_difficult", label: "Too difficult" },
  { key: "ambiguous", label: "Ambiguous" },
  { key: "poor_source", label: "Poor source" },
  { key: "poor_cut", label: "Poor cut/mask" },
  { key: "too_detailed", label: "Too detailed" },
  { key: "too_similar", label: "Too similar" },
  { key: "mobile_usability", label: "Mobile usability" },
  { key: "scoring_concern", label: "Scoring concern" },
  { key: "copyright", label: "Copyright/source concern" },
  { key: "other", label: "Other" },
] as const;
export type DoodleRejectReason = (typeof DOODLE_REJECT_REASONS)[number]["key"];
export const isDoodleRejectReason = (v: string): v is DoodleRejectReason =>
  DOODLE_REJECT_REASONS.some((r) => r.key === v);

/** How long players' submitted strokes are kept (the score stays on DailyGamePlay). */
export const DOODLE_SUBMISSION_RETENTION_DAYS = 3;
