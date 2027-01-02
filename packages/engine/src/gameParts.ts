import type { DailyGameProps } from "./core/types.js";
import type { AssumptionDriftProps } from "./games/assumption-drift/AssumptionDrift.js";
import type { BlackSwanProps } from "./games/black-swan/BlackSwan.js";
import type { BoxPlotProps } from "./games/box-plot/BoxPlot.js";
import type { DoodleProps } from "./games/doodle/Doodle.js";
import type { PuttyProps } from "./games/putty/Putty.js";
import type { SeafarerProps } from "./games/seafarer/Seafarer.js";
import type { WordWebProps } from "./games/wordweb/WordWeb.js";
import { lazyGame } from "./ui/lazyGame.js";

// Every game, each in a file of its own once built. Only types may be imported from them here.
export const AssumptionDrift = lazyGame<AssumptionDriftProps>(() =>
  import("./games/assumption-drift/AssumptionDrift.js").then((m) => m.AssumptionDrift),
);
export const BlackSwan = lazyGame<BlackSwanProps>(() =>
  import("./games/black-swan/BlackSwan.js").then((m) => m.BlackSwan),
);
export const BoxPlot = lazyGame<BoxPlotProps>(() =>
  import("./games/box-plot/BoxPlot.js").then((m) => m.BoxPlot),
);
export const CubeRush = lazyGame<DailyGameProps>(() =>
  import("./games/cube-rush/CubeRush.js").then((m) => m.CubeRush),
);
export const Doodle = lazyGame<DoodleProps>(() =>
  import("./games/doodle/Doodle.js").then((m) => m.Doodle),
);
export const Putty = lazyGame<PuttyProps>(() =>
  import("./games/putty/Putty.js").then((m) => m.Putty),
);
export const RiskPool = lazyGame<DailyGameProps>(() =>
  import("./games/risk-pool/RiskPool.js").then((m) => m.RiskPool),
);
export const Seafarer = lazyGame<SeafarerProps>(() =>
  import("./games/seafarer/Seafarer.js").then((m) => m.Seafarer),
);
export const Sleight = lazyGame<DailyGameProps>(() =>
  import("./games/sleight/Sleight.js").then((m) => m.Sleight),
);
export const WordWeb = lazyGame<WordWebProps>(() =>
  import("./games/wordweb/WordWeb.js").then((m) => m.WordWeb),
);
