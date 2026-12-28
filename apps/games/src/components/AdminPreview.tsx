"use client";

import { AtlasGame, Doodle, type DoodleApi } from "@stoutalligator/engine";
import "@stoutalligator/engine/styles.css";
import { useMemo } from "react";

import { adminDoodlePuzzle, adminDoodleScore } from "@/app/admin/actions";
import { memoryGameStorage } from "@/lib/memoryGameStorage";

/** Plays a draft in place: throwaway storage, nothing recorded anywhere. */
export function AdminPreview(
  props:
    | { game: "putty"; date: string; variant: number }
    | { game: "putty-course"; date: string; variants: readonly number[] }
    | { game: "box-plot"; date: string; picture: unknown }
    | { game: "doodle"; variantId: string; date: string },
) {
  const storage = useMemo(() => memoryGameStorage(), []);
  const doodleApi = useMemo<DoodleApi | null>(
    () =>
      props.game === "doodle"
        ? {
            load: async (date) => {
              const puzzle = await adminDoodlePuzzle(props.variantId);
              return puzzle ? { date, puzzle } : null;
            },
            submit: (_date, _puzzleId, strokes) => adminDoodleScore(props.variantId, strokes),
          }
        : null,
    [props],
  );
  if (props.game === "doodle" && doodleApi)
    return <Doodle api={doodleApi} date={props.date} storage={storage} />;
  if (props.game === "putty")
    return (
      <AtlasGame
        game="putty"
        date={props.date}
        puttyVariant={props.variant}
        puttyNote="Admin preview"
        storage={storage}
      />
    );
  if (props.game === "putty-course") {
    const [variant, ...sides] = props.variants;
    return (
      <AtlasGame
        game="putty"
        date={props.date}
        packs={[{ date: props.date, variant, sides }]}
        puttyNote="Admin preview"
        storage={storage}
      />
    );
  }
  if (props.game === "box-plot")
    return (
      <AtlasGame
        game="box-plot"
        date={props.date}
        // biome-ignore lint/suspicious/noExplicitAny: the stored picture is the engine's ColorPicture
        boxPlotPicture={props.picture as any}
        storage={storage}
      />
    );
  return null;
}
