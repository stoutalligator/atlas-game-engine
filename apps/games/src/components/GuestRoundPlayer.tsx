"use client";

import { BlackSwan, type BlackSwanApi, Doodle, type DoodleApi } from "@stoutalligator/engine";
import type { GuestStart } from "@stoutalligator/engine/db";
import { useMemo } from "react";
import "@stoutalligator/engine/styles.css";

import {
  guestCheckOutlier,
  guestLoadDoodle,
  guestLoadOutlier,
  guestLockOutlier,
  guestOpenOutlier,
  guestSubmitDoodle,
} from "@/app/play/guestActions";
import { memoryGameStorage } from "@/lib/memoryGameStorage";

/** A visitor's one practice round of Doodle or Outlier (an earlier day's puzzle), scored but never saved. */
export function GuestRoundPlayer({ start, pass }: { start: GuestStart; pass: string }) {
  const storage = useMemo(() => memoryGameStorage(), []);
  const ids = start.game === "black-swan" ? start.questionIds : null;
  const outlierApi = useMemo<BlackSwanApi | null>(
    () =>
      ids
        ? {
            load: (date) => guestLoadOutlier(ids, date, pass),
            open: () => guestOpenOutlier(ids, pass),
            check: (_d, slot, input) => guestCheckOutlier(ids, slot, input, pass),
            lock: (_d, slot, label, input) => guestLockOutlier(ids, slot, label, input, pass),
          }
        : null,
    [ids, pass],
  );
  const doodleApi = useMemo<DoodleApi>(
    () => ({
      load: (date) => guestLoadDoodle(date, pass),
      submit: (date, puzzleId, strokes) => guestSubmitDoodle(date, puzzleId, strokes, pass),
    }),
    [pass],
  );
  return start.game === "doodle" ? (
    <Doodle api={doodleApi} date={start.date} storage={storage} />
  ) : outlierApi ? (
    <BlackSwan api={outlierApi} date={start.date} storage={storage} />
  ) : null;
}
