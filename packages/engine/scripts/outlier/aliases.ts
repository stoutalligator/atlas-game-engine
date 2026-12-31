/**
 * Adds the hand-picked aliases (extraAliases.ts) to entities already stored,
 * without fetching anything.
 *
 *   pnpm --filter @stoutalligator/engine outlier:aliases -- --dry   # show what would change
 *   pnpm --filter @stoutalligator/engine outlier:aliases
 */
import {
  EXTRA_ALIASES,
  withExtraAliases,
} from "../../src/games/black-swan/content/outlier/extraAliases.js";
import { formKeys } from "../../src/games/black-swan/content/outlier/play.js";
import { connect } from "./lib/store.js";

const dry = process.argv.includes("--dry");

async function main() {
  const { db, host } = connect();
  try {
    console.log(`Extra aliases on ${host}${dry ? " — dry run" : ""}`);
    for (const [bankId, byLabel] of Object.entries(EXTRA_ALIASES)) {
      const rows = await db.blackSwanEntity.findMany({
        where: { bankId, label: { in: Object.keys(byLabel) } },
        select: { id: true, label: true, aliases: true },
      });
      const found = new Set(rows.map((r) => r.label));
      const missing = Object.keys(byLabel).filter((l) => !found.has(l));
      if (missing.length) console.log(`  ! ${bankId}: not in the bank: ${missing.join(", ")}`);
      for (const r of rows) {
        const aliases = withExtraAliases(bankId, r.label, r.aliases);
        if (aliases.length === r.aliases.length) continue;
        console.log(`  ${bankId} · ${r.label}: + ${aliases.slice(r.aliases.length).join(", ")}`);
        if (!dry)
          await db.blackSwanEntity.update({
            where: { id: r.id },
            data: { aliases, keys: formKeys(r.label, aliases) },
          });
      }
    }
  } finally {
    await db.$disconnect();
  }
}

main();
