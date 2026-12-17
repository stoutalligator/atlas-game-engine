// Picks the database a content script writes to. Content is made in develop (or a local database) and
// promoted from there, so production is refused.
//   DATABASE_URL=...              the connection string (no `?schema=`)
//   --env develop|staging|local   a label for the log and the alerts; default "develop"
import { createGamesDb } from "../../src/db/client.js";

export const args = process.argv.slice(2);
export const flag = (name: string) => args.includes(`--${name}`);
export const value = (name: string) => {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

/** The connection a content script uses, refusing production. */
export function pickDatabase(game: string) {
  const envName = value("env") ?? "develop";
  if (envName === "production" || envName === "main") {
    console.error(
      `The ${game} pipeline writes to develop (or staging/local); promote content from there.`,
    );
    process.exit(1);
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("Set DATABASE_URL to the database to write to.");
    process.exit(1);
  }
  const db = createGamesDb({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX) || undefined,
  });
  return { envName, connectionString, host: new URL(connectionString).host, db };
}

export const notice = (msg: string) =>
  console.log(process.env.GITHUB_ACTIONS ? `::notice::${msg}` : `ℹ ${msg}`);
export const warn = (msg: string) =>
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : `⚠ ${msg}`);

/** Prints the message and stops, for the authoring scripts. */
export function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}
