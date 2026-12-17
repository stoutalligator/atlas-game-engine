// What's saved for a rule-based question, in place of one row per answer: how
// many answers it has, how to tier any of them, the Black Swan, the most common
// answers (for the result's chart) and enough of each tier's familiarity values
// to place an answer within its tier. Built by the pipeline from the bank and
// the question's rule; read by the game. Pure.
import {
  BLACK_SWAN_LIST_LIMIT,
  BLACK_SWAN_TIERS,
  BLACK_SWAN_TIER_KEYS,
  type BlackSwanSlotResult,
  type BlackSwanTierKey,
} from "../../logic.js";

import { type TierScale, byFame, tierOnScale, tierScale } from "./tiers.js";

/** Each tier keeps at most this many familiarity values; longer tiers are thinned evenly. */
const SPREAD = 201;
/** How many of the crowd's most-picked answers are always in a result's list (as in the engine). */
const TOP_PICKS = 40;

export interface ScoredAnswer {
  id: string;
  label: string;
  familiarity: number;
}

export interface ListedAnswer {
  label: string;
  tier: BlackSwanTierKey;
  /** Rarity position (0–1), for the chart. */
  p: number;
}

export interface QuestionSummary {
  v: 1;
  count: number;
  tierCounts: Record<BlackSwanTierKey, number>;
  scale: TierScale;
  /** `chosen`: picked by hand, so it stays the Black Swan when the question is rebuilt. */
  swan: ScoredAnswer & { fact: string | null; chosen: boolean };
  /** Answers moved by hand (`swan:review -- set-tier`), by entity id. */
  overrides: Record<string, BlackSwanTierKey>;
  /** The most common answers, most common first. */
  common: ListedAnswer[];
  /** Each tier's familiarity values, most familiar first. */
  spread: Record<BlackSwanTierKey, number[]>;
}

export interface SummaryChoices {
  /** Label of the answer to make the Black Swan; the least familiar one otherwise. */
  swan?: string;
  fact?: string | null;
  overrides?: Record<string, BlackSwanTierKey>;
}

const tierIndex = (key: BlackSwanTierKey) => BLACK_SWAN_TIER_KEYS.indexOf(key);
const BOUNDS = [0, ...BLACK_SWAN_TIERS.slice(0, 4).map((t) => t.upTo), 1];

/** Position of the j-th of `size` answers in tier t (the engine's tierPosition). */
const position = (tier: BlackSwanTierKey, j: number, size: number) => {
  const t = tierIndex(tier);
  return BOUNDS[t] + ((BOUNDS[t + 1] - BOUNDS[t]) * (j + 0.5)) / Math.max(1, size);
};

const perTier = <T>(value: () => T) =>
  Object.fromEntries(BLACK_SWAN_TIER_KEYS.map((k) => [k, value()])) as Record<BlackSwanTierKey, T>;

function thin(values: number[]): number[] {
  if (values.length <= SPREAD) return values;
  return Array.from(
    { length: SPREAD },
    (_, k) => values[Math.round((k * (values.length - 1)) / (SPREAD - 1))],
  );
}

/** Every answer with its tier, plus the summary that reproduces those tiers. */
export function summarize<T extends ScoredAnswer>(
  answers: readonly T[],
  choices: SummaryChoices = {},
): { summary: QuestionSummary; tiered: Array<T & { tier: BlackSwanTierKey }> } {
  if (answers.length < 5)
    throw new Error(`only ${answers.length} answers (a question needs at least 5)`);
  const sorted = [...answers].sort(byFame);
  const swan = choices.swan
    ? sorted.find((a) => a.label.toLowerCase() === choices.swan!.toLowerCase())
    : sorted[sorted.length - 1];
  if (!swan) throw new Error(`"${choices.swan}" isn't one of the answers`);
  const scale = tierScale(sorted.filter((a) => a.id !== swan.id));
  const overrides: Record<string, BlackSwanTierKey> = {};
  const tiered = sorted.map((a) => {
    const moved = a.id === swan.id ? undefined : choices.overrides?.[a.id];
    if (moved) overrides[a.id] = moved;
    const tier: BlackSwanTierKey = a.id === swan.id ? "swan" : (moved ?? tierOnScale(scale, a));
    return { ...a, tier };
  });
  // Most common first, as the engine orders them: by tier, then familiarity.
  tiered.sort((a, b) => tierIndex(a.tier) - tierIndex(b.tier) || byFame(a, b));

  const tierCounts = perTier(() => 0);
  const spread = perTier((): number[] => []);
  for (const a of tiered) {
    tierCounts[a.tier]++;
    spread[a.tier].push(a.familiarity);
  }
  const seen = perTier(() => 0);
  const common: ListedAnswer[] = [];
  for (const a of tiered.slice(0, BLACK_SWAN_LIST_LIMIT))
    common.push({
      label: a.label,
      tier: a.tier,
      p: position(a.tier, seen[a.tier]++, tierCounts[a.tier]),
    });
  for (const k of BLACK_SWAN_TIER_KEYS) spread[k] = thin(spread[k]);

  return {
    summary: {
      v: 1,
      count: tiered.length,
      tierCounts,
      scale,
      swan: {
        id: swan.id,
        label: swan.label,
        familiarity: swan.familiarity,
        fact: choices.fact?.trim() || null,
        chosen: !!choices.swan,
      },
      overrides,
      common,
      spread,
    },
    tiered,
  };
}

/** The hand-made choices of a saved summary that still apply to these answers. */
export function keptChoices(
  old: QuestionSummary | null,
  answers: ReadonlyArray<{ id: string; label: string }>,
): SummaryChoices {
  if (!old) return {};
  const swan = answers.find((a) => a.id === old.swan.id);
  return {
    overrides: old.overrides,
    swan: swan && (old.swan.chosen || old.swan.fact) ? swan.label : undefined,
    // A fact belongs to its answer: it goes if that answer is no longer in the list.
    fact: swan ? old.swan.fact : null,
  };
}

/** Where `value` falls in a tier of `size` answers, from its (possibly thinned) values. */
function rankIn(values: number[], size: number, value: number): number {
  if (values.length <= 1) return 0;
  let lo = 0; // first value not above ours
  while (lo < values.length && values[lo] > value) lo++;
  let hi = lo; // first value below ours
  while (hi < values.length && values[hi] >= value) hi++;
  let at: number;
  if (hi > lo)
    at = (lo + hi - 1) / 2; // ties share the middle of their run
  else if (lo === 0) at = 0;
  else if (lo === values.length) at = values.length - 1;
  else at = lo - 1 + (values[lo - 1] - value) / (values[lo - 1] - values[lo]);
  return Math.round((at * (size - 1)) / (values.length - 1));
}

/** The tier and rarity position of one answer. */
export function placeOf(summary: QuestionSummary, a: ScoredAnswer): ListedAnswer {
  const listed = summary.common.find((c) => c.label === a.label);
  if (listed) return listed;
  const tier: BlackSwanTierKey =
    a.id === summary.swan.id ? "swan" : (summary.overrides[a.id] ?? tierOnScale(summary.scale, a));
  const size = summary.tierCounts[tier];
  return {
    label: a.label,
    tier,
    p: position(tier, rankIn(summary.spread[tier], size, a.familiarity), size),
  };
}

/**
 * The engine's scoreGuess for a summarized question. `mine` is the locked-in
 * answer (null for a miss) and `picked` the answers the crowd has locked in.
 */
export function scoreFromSummary(
  summary: QuestionSummary,
  questionId: string,
  mine: ScoredAnswer | null,
  input: string,
  picked: ReadonlyArray<{ answer: ScoredAnswer; picks: number }> = [],
): BlackSwanSlotResult {
  const counts = new Map(picked.map((p) => [p.answer.label, Math.max(0, p.picks)]));
  const listed = new Map<string, ListedAnswer>();
  const add = (a: ListedAnswer) => listed.set(a.label, a);
  summary.common.forEach(add);
  add(placeOf(summary, summary.swan));
  const me = mine ? placeOf(summary, mine) : null;
  if (me) add(me);
  for (const p of [...picked].sort((a, b) => b.picks - a.picks).slice(0, TOP_PICKS))
    add(placeOf(summary, p.answer));

  const ranking = [...listed.values()]
    .sort((a, b) => a.p - b.p)
    .map((a) => ({ ...a, picks: counts.get(a.label) ?? 0 }));
  return {
    questionId,
    input,
    label: me?.label ?? null,
    tier: me?.tier ?? null,
    points: me ? BLACK_SWAN_TIERS[tierIndex(me.tier)].points : 0,
    p: me?.p ?? null,
    picks: me ? (counts.get(me.label) ?? 0) : null,
    players: [...counts.values()].reduce((t, n) => t + n, 0),
    answerCount: summary.count,
    tierCounts: { ...summary.tierCounts },
    swan: { label: summary.swan.label, fact: summary.swan.fact },
    ranking,
    more: Math.max(0, summary.count - ranking.length),
  };
}
