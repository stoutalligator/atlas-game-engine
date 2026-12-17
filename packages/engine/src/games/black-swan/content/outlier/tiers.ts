// Tiers from familiarity, Krillion-style: relative to the list, on a log scale.
//
// Each answer is placed by how far its log familiarity sits below the list's
// top, as a fraction of the list's spread (top ≈ 99th percentile, floor ≈ 5th,
// so one outlier can't stretch the scale). Tight lists (countries, U.S. states)
// spread across all tiers; long-tail lists (every mathematician) put nearly
// everything in Tail, because most answers sit far below the famous few.
import type { BlackSwanTierKey } from "../../logic.js";

/** Fractions of the spread (from the top) where Expected, Within σ and Tail begin. */
export const TIER_CUTS: readonly [number, number, number] = [0.25, 0.5, 0.75];

/** What it takes to tier any one answer of a list without the rest of it. */
export interface TierScale {
  top: number;
  span: number;
  /** The most familiar answer, always Mode. */
  firstId: string;
}

type Scored = { familiarity: number };

const logOf = (familiarity: number) => Math.log10(Math.max(0, familiarity) + 1);

export const byFame = <T extends Scored & { label: string }>(a: T, b: T) =>
  b.familiarity - a.familiarity || a.label.localeCompare(b.label);

/** The scale of a list, from every answer but the Black Swan, most familiar first. */
export function tierScale(rest: ReadonlyArray<Scored & { id: string }>): TierScale {
  // The scale comes from answers with any familiarity at all; unknown ones
  // (no English article) would stretch it and are Tail regardless.
  const known = rest.map((a) => logOf(a.familiarity)).filter((x) => x > 0);
  const at = (p: number) =>
    known[Math.min(known.length - 1, Math.max(0, Math.floor(p * known.length)))] ?? 0;
  const top = at(0.01);
  return { top, span: Math.max(top - at(0.95), 1e-9), firstId: rest[0]?.id ?? "" };
}

/** The tier of an answer that isn't the Black Swan. */
export function tierOnScale(
  scale: TierScale,
  answer: Scored & { id: string },
  cuts: readonly [number, number, number] = TIER_CUTS,
): BlackSwanTierKey {
  if (answer.id === scale.firstId) return "mode";
  const L = logOf(answer.familiarity);
  if (L <= 0) return "tail";
  const d = (scale.top - L) / scale.span;
  return d < cuts[0] ? "mode" : d < cuts[1] ? "expected" : d < cuts[2] ? "sigma" : "tail";
}
