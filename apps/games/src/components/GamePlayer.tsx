"use client";

import {
  AtlasGame,
  type GameId,
  type GameResult,
  type GameStorage,
  localDateKey,
} from "@stoutalligator/engine";
import { useCallback, useEffect, useMemo, useState } from "react";
import "@stoutalligator/engine/styles.css";

import {
  loadDailyGameSave,
  removeDailyGameSave,
  saveDailyGameSave,
  startDailyGame,
  submitDailyGame,
} from "@/app/play/actions";
import { syncedGameStorage } from "@/lib/syncedGameStorage";

/** Fired after a finish is saved, so the leaderboard can refresh. */
export const GAME_SUBMITTED_EVENT = "games:submitted";

const accountStorage = (): GameStorage =>
  syncedGameStorage({
    load: async (key) => (await loadDailyGameSave(key))?.value,
    save: async (key, value) => {
      await saveDailyGameSave(key, value);
    },
    remove: (key) => removeDailyGameSave(key),
  });

/**
 * Today's puzzle for the player's local date. Signed in: progress follows the account and finishes
 * count on the leaderboard. Guest: the engine's own browser storage (stats and streaks stay in this browser).
 */
export function GamePlayer({
  game,
  packs,
  signedIn,
}: { game: GameId; packs: unknown[]; signedIn: boolean }) {
  const [resultTags, setResultTags] = useState<string[]>([]);
  const storage = useMemo(() => (signedIn ? accountStorage() : undefined), [signedIn]);

  useEffect(() => {
    if (signedIn) startDailyGame(game, localDateKey()).catch(() => {});
  }, [game, signedIn]);

  const onComplete = useCallback(
    (result: GameResult) => {
      if (!signedIn) return;
      submitDailyGame({
        game,
        date: result.date,
        durationSec: result.durationSec,
        proof: result.proof,
      })
        .then((res) => {
          setResultTags(res.tags);
          window.dispatchEvent(new Event(GAME_SUBMITTED_EVENT));
        })
        .catch(() => {});
    },
    [game, signedIn],
  );

  return (
    <AtlasGame
      game={game}
      packs={packs}
      storage={storage}
      onComplete={onComplete}
      resultTags={resultTags}
    />
  );
}
