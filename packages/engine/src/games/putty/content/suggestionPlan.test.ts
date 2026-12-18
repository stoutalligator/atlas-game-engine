import assert from "node:assert/strict";
import { test } from "vitest";

import { type PuttyFeatureFeedback, suggestionPlan } from "./suggestionPlan.js";

const feedback = (patch: Partial<PuttyFeatureFeedback>): PuttyFeatureFeedback => ({
  feature: "canyon",
  suggested: 0,
  approved: 0,
  rejected: 0,
  reasons: {},
  openReports: 0,
  approvedTilt: null,
  ...patch,
});

test("an unreviewed kind of hole gets two suggestions a day, no lean", () => {
  assert.deepEqual(suggestionPlan(undefined), { want: 2, lean: 0 });
  assert.deepEqual(suggestionPlan(feedback({ approved: 1, rejected: 1 })), { want: 2, lean: 0 });
});

test("a kind rejected often gets a third suggestion", () => {
  assert.equal(suggestionPlan(feedback({ approved: 2, rejected: 3 })).want, 3);
  // Too few reviews to judge.
  assert.equal(suggestionPlan(feedback({ approved: 0, rejected: 2 })).want, 2);
});

test("too easy / too hard rejections lean the next picks", () => {
  assert.equal(suggestionPlan(feedback({ rejected: 3, reasons: { too_easy: 3 } })).lean, 1);
  assert.equal(
    suggestionPlan(feedback({ rejected: 3, reasons: { too_hard: 3, too_easy: 1 } })).lean,
    -1,
  );
  assert.equal(
    suggestionPlan(feedback({ rejected: 3, reasons: { too_hard: 2, too_easy: 1 } })).lean,
    0,
  );
});
