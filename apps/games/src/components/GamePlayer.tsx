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
  getPuttyBestRound,
  loadDailyGameSave,
  recordDailyReplay,
  removeDailyGameSave,
  saveDailyGameSave,
  startDailyGame,
  submitDailyGame,
} from "@/app/play/actions";
import { GAME_SUBMITTED_EVENT } from "@/lib/dailyStatus";
import { memoryGameStorage } from "@/lib/memoryGameStorage";
import { syncedGameStorage } from "@/lib/syncedGameStorage";

/** How long the best round waits for the player's own finish to be saved, ms. */
const SAVE_WAIT = 6000;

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

  // The server shows the best round only once this player's finish is in, so asking waits for that.
  const [saved] = useState(() => {
    let done = () => {};
    const wait = new Promise<void>((resolve) => {
      done = resolve;
    });
    return { wait, done };
  });
  const bestRound = useCallback(
    async (date: string) => {
      if (!signedIn) return null;
      if (!replayDate)
        await Promise.race([saved.wait, new Promise((r) => setTimeout(r, SAVE_WAIT))]);
      return getPuttyBestRound(date);
    },
    [signedIn, replayDate, saved],
  );

  const onComplete = useCallback(
    (result: GameResult) => {
      if (!signedIn) return;
      if (replayDate) {
        recordDailyReplay(game, replayDate)
          .then(() => window.dispatchEvent(new Event(GAME_SUBMITTED_EVENT)))
          .catch(() => {});
        return;
      }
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
        .catch(() => {})
        .finally(saved.done);
    },
    [game, signedIn, replayDate, saved],
  );

  return (
    <AtlasGame
      game={game}
      packs={packs}
      date={replayDate}
      storage={storage}
      onComplete={onComplete}
      resultTags={resultTags}
      puttyBestRound={bestRound}
    />
  );
}
