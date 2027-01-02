import type { DailyGameProps, GameId } from "./core/types.js";
import {
  AssumptionDrift,
  BlackSwan,
  BoxPlot,
  CubeRush,
  Doodle,
  Putty,
  RiskPool,
  Seafarer,
  Sleight,
  WordWeb,
} from "./gameParts.js";
import type { BlackSwanApi } from "./games/black-swan/BlackSwan.js";
import type { ColorPicture } from "./games/box-plot/library.js";
import type { DoodleApi } from "./games/doodle/Doodle.js";
import type { PuttyProps } from "./games/putty/Putty.js";
import type { SeafarerProps } from "./games/seafarer/Seafarer.js";
import { ResultTagsContext } from "./ui/Shell.js";

export interface AtlasGameProps extends DailyGameProps {
  game: GameId;
  /**
   * Host content (raw JSON): Assumption Drift packs in rotation order,
   * Word Web puzzles for today and nearby days, Box Plot's scheduled
   * days (`{ date, picture }`) or Putty's (`{ date, variant }`). Ignored by
   * other games.
   */
  packs?: readonly unknown[];
  /** Black Swan only: the host's server calls (answers and rarity stay server-side). */
  blackSwanApi?: BlackSwanApi;
  /**
   * Box Plot only: the day's picture from the host's schedule (square or
   * shaped). Without it, the built-in library's picture for the date plays.
   */
  boxPlotPicture?: ColorPicture;
  /** Putty only: play this variant of the date's hole, whatever `packs` say (an admin preview). */
  puttyVariant?: number;
  /** Putty only: a line over the hole, e.g. "Admin preview". */
  puttyNote?: string;
  /**
   * Putty only: the day's best round, watched as a ghost once the player has finished. The host
   * must answer only a player whose own round for the date is in.
   */
  puttyBestRound?: PuttyProps["bestRound"];
  /** Doodle only: the host's server calls (the answer stays server-side until submitting). */
  doodleApi?: DoodleApi;
  /**
   * Seafarer only: the pack, which challenge to show, and the player's
   * progress (Seafarer advances per player, not per date).
   */
  seafarer?: Omit<SeafarerProps, "storage">;
  /**
   * Tags for today's finish, from the host's records ("Personal best!",
   * "No hints!", "🔥 5-day streak"). Shown in the result panel once the
   * puzzle is done; pass them after the host has saved the result.
   */
  resultTags?: readonly string[];
}

/** Renders any ATLAS daily game by id — the one component a host needs. */
export function AtlasGame({ resultTags = [], ...props }: AtlasGameProps) {
  return (
    <ResultTagsContext.Provider value={resultTags}>
      <Game {...props} />
    </ResultTagsContext.Provider>
  );
}

function Game({
  game,
  packs = [],
  blackSwanApi,
  doodleApi,
  seafarer,
  boxPlotPicture,
  puttyVariant,
  puttyNote,
  puttyBestRound,
  ...props
}: Omit<AtlasGameProps, "resultTags">) {
  switch (game) {
    case "assumption-drift":
      return <AssumptionDrift packs={packs} {...props} />;
    case "box-plot":
      return <BoxPlot picture={boxPlotPicture} scheduled={packs} {...props} />;
    case "cube-rush":
      return <CubeRush {...props} />;
    case "putty":
      return (
        <Putty
          scheduled={packs}
          variant={puttyVariant}
          note={puttyNote}
          bestRound={puttyBestRound}
          {...props}
        />
      );
    case "risk-pool":
      return <RiskPool {...props} />;
    case "sleight":
      return <Sleight {...props} />;
    case "wordweb":
      return <WordWeb puzzles={packs} {...props} />;
    case "black-swan":
      return blackSwanApi ? (
        <BlackSwan api={blackSwanApi} {...props} />
      ) : (
        <div className="ag-root ag-error">Black Swan needs a blackSwanApi from the host.</div>
      );
    case "doodle":
      return doodleApi ? (
        <Doodle api={doodleApi} {...props} />
      ) : (
        <div className="ag-root ag-error">Doodle needs a doodleApi from the host.</div>
      );
    case "seafarer":
      return seafarer ? (
        <Seafarer {...seafarer} storage={props.storage} />
      ) : (
        <div className="ag-root ag-error">Seafarer needs its pack and progress from the host.</div>
      );
  }
}
