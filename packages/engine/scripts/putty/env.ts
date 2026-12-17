// Picks the database a Putty script writes to. Putty content is made in develop (or a local
// database) and promoted from there, so production is refused.
//   DATABASE_URL=...           the connection string (no `?schema=`)
//   --env develop|staging|local   a label for the log and the alert; default "develop"
export const args = process.argv.slice(2);
export const flag = (name: string) => args.includes(`--${name}`);
export const value = (name: string) => {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

export function pickPuttyDatabase(): { envName: string; connectionString: string; host: string } {
  const envName = value("env") ?? "develop";
  if (envName === "production" || envName === "main") {
    console.error(
      "The Putty pipeline writes to develop (or staging/local); promote content from there.",
    );
    process.exit(1);
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("Set DATABASE_URL to the database to write to.");
    process.exit(1);
  }
  return { envName, connectionString, host: new URL(connectionString).host };
}
