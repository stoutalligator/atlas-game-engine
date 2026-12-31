"use client";

import { BlackSwan, type BlackSwanApi, Doodle, type DoodleApi } from "@stoutalligator/engine";
import { useCallback, useMemo } from "react";
import "@stoutalligator/engine/styles.css";

import {
  blackSwanDistribution,
  checkBlackSwanGuess,
  loadBlackSwan,
  loadDoodle,
  lockBlackSwanGuess,
  openBlackSwanSlot,
  submitDoodle,
} from "@/app/play/actions";
import { GAME_SUBMITTED_EVENT } from "@/lib/dailyStatus";

const refreshBoard = () => window.dispatchEvent(new Event(GAME_SUBMITTED_EVENT));

/** Doodle is scored on the server, so the engine talks to these actions. */
export function DoodlePlayer() {
  const api = useMemo<DoodleApi>(() => ({ load: loadDoodle, submit: submitDoodle }), []);
  return <Doodle api={api} onComplete={useCallback(refreshBoard, [])} />;
}

/** Outlier scores each answer on the server. */
export function OutlierPlayer() {
  const api = useMemo<BlackSwanApi>(
    () => ({
      load: loadBlackSwan,
      open: openBlackSwanSlot,
      check: checkBlackSwanGuess,
      lock: lockBlackSwanGuess,
      distribution: blackSwanDistribution,
    }),
    [],
  );
  return <BlackSwan api={api} onComplete={useCallback(refreshBoard, [])} />;
}
