"use client";

import { BlackSwan, type BlackSwanApi, Doodle, type DoodleApi } from "@stoutalligator/engine";
import type { GuestStart } from "@stoutalligator/engine/db";
import { useCallback, useMemo } from "react";
import "@stoutalligator/engine/styles.css";

import { recordDailyReplay } from "@/app/play/actions";
import {
  guestCheckOutlier,
  guestLoadDoodle,
  guestLoadOutlier,
  guestLockOutlier,
  guestOpenOutlier,
  guestSubmitDoodle,
} from "@/app/play/guestActions";
import { GAME_SUBMITTED_EVENT } from "@/lib/dailyStatus";
import { memoryGameStorage } from "@/lib/memoryGameStorage";

/**
 * One practice round of Doodle or Outlier (an earlier day's puzzle), scored but never saved. With
 * `replay`, finishing it ticks that day on the player's calendar.
 */
export function GuestRoundPlayer({
  start,
  pass,
  replay = false,
}: { start: GuestStart; pass: string; replay?: boolean }) {
  const onComplete = useCallback(() => {
    if (!replay) return;
    recordDailyReplay(start.game, start.date)
      .then(() => window.dispatchEvent(new Event(GAME_SUBMITTED_EVENT)))
      .catch(() => {});
  }, [replay, start]);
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
    <Doodle api={doodleApi} date={start.date} storage={storage} onComplete={onComplete} />
  ) : outlierApi ? (
    <BlackSwan api={outlierApi} date={start.date} storage={storage} onComplete={onComplete} />
  ) : null;
}
