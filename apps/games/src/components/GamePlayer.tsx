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
import { memoryGameStorage } from "@/lib/memoryGameStorage";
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
  replayDate,
}: {
  game: GameId;
  packs: unknown[];
  signedIn: boolean;
  /** Games Premium: play that earlier day for fun. Throwaway storage; nothing is sent, so it never counts. */
  replayDate?: string;
}) {
  const [resultTags, setResultTags] = useState<string[]>([]);
  const storage = useMemo(
    () => (replayDate ? memoryGameStorage() : signedIn ? accountStorage() : undefined),
    [signedIn, replayDate],
  );

  useEffect(() => {
    if (signedIn && !replayDate) startDailyGame(game, localDateKey()).catch(() => {});
  }, [game, signedIn, replayDate]);

  const onComplete = useCallback(
    (result: GameResult) => {
      if (!signedIn || replayDate) return;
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
    [game, signedIn, replayDate],
  );

  return (
    <AtlasGame
      game={game}
      packs={packs}
      date={replayDate}
      storage={storage}
      onComplete={onComplete}
      resultTags={resultTags}
    />
  );
}
