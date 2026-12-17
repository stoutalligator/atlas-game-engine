// Box Plot review vocabulary: pure constants with no database, safe for browser code.

/** Rejection reasons offered in the review queue. */
export const BOX_PLOT_REJECT_REASONS = [
  { key: "too_easy", label: "Too easy" },
  { key: "too_difficult", label: "Too difficult" },
  { key: "shape_gives_away", label: "Shape gives it away" },
  { key: "picture_unclear", label: "Picture unclear" },
  { key: "awkward_corners", label: "Awkward corners" },
  { key: "too_similar", label: "Too similar" },
  { key: "mobile_usability", label: "Mobile usability" },
  { key: "other", label: "Other" },
] as const;
export type BoxPlotRejectReason = (typeof BOX_PLOT_REJECT_REASONS)[number]["key"];
export const isBoxPlotRejectReason = (v: string): v is BoxPlotRejectReason =>
  BOX_PLOT_REJECT_REASONS.some((r) => r.key === v);

/** Who "reviewed" library squares: they were already the daily game. */
export const BOX_PLOT_LIBRARY_REVIEWER = "built-in library";
