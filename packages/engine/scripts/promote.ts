/**
 * Promote the games' content between Neon environments (develop → staging → production).
 *
 *   pnpm --filter @stoutalligator/engine promote -- <from> <to>                  # compare, write the SQL file, change nothing
 *   pnpm --filter @stoutalligator/engine promote -- <from> <to> --apply          # ...and apply it to <to>
 *   pnpm --filter @stoutalligator/engine promote -- staging production --apply --confirm-production
 *
 * <from>/<to> are develop | staging | production. Connection strings come from
 * CONTENT_DB_DEVELOP / CONTENT_DB_STAGING / CONTENT_DB_PRODUCTION (CI sets them from secrets).
 *
 * Only the content tables in the "games" schema are compared (CONTENT_TABLES in lib/promote.ts):
 * Putty, Box Plot, Doodle and Outlier sources, variants, banks, questions and schedules. Plays, saves,
 * guesses, voyages, passes and purchases are never read or written. Rows are matched by primary key;
 * the target ends up with exactly the source's content rows: new rows inserted, changed rows updated,
 * rows missing from the source deleted. The exception is puzzle days that are already playable: each
 * database owns those (see ownedDay).
 *
 * The generated SQL file (content-releases/) is the reviewable record. It runs as one transaction and
 * refuses to apply if any target row it updates or deletes changed since the file was generated.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

import {
  CONTENT_TABLES,
  type Row,
  SCHEMA,
  type Table,
  type TableDiff,
  type TableMeta,
  buildStatements,
  diffRows,
  ownedDay,
  q,
  qt,
  totalChanges,
  withoutOwnedDays,
} from "./lib/promote.js";

const ENVS = ["develop", "staging", "production"] as const;
type EnvName = (typeof ENVS)[number];

const fail = (message: string): never => {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
};

const hostOf = (url: string) => new URL(url).host.split(".")[0];

function resolveUrl(env: EnvName): string {
  const name = `CONTENT_DB_${env.toUpperCase()}`;
  const url = process.env[name];
  if (!url || !/^postgres(ql)?:\/\//.test(url)) fail(`Set ${name} to ${env}'s connection string.`);
  return (url as string).replace("-pooler.", "."); // the direct host: one transaction, no pgbouncer
}

type Db = pg.Client;
const query = async <T>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> =>
  (await db.query(sql, params)).rows as T[];

// ── reading the databases ─────────────────────────────────────────────────────

async function migrations(db: Db): Promise<string[]> {
  const exists = await query<{ ok: boolean }>(
    db,
    `SELECT to_regclass('games._prisma_migrations') IS NOT NULL AS ok`,
  );
  if (!exists[0].ok) return [];
  return (
    await query<{ name: string }>(
      db,
      `SELECT migration_name AS name FROM ${SCHEMA}._prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1`,
    )
  ).map((r) => r.name);
}

const tableExists = async (db: Db, table: Table) =>
  (await query<{ ok: boolean }>(db, "SELECT to_regclass($1) IS NOT NULL AS ok", [qt(table)]))[0].ok;

async function tableMeta(db: Db, table: Table): Promise<TableMeta> {
  const cols = await query<{ name: string }>(
    db,
    `SELECT a.attname::text AS name FROM pg_attribute a
      WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
    [qt(table)],
  );
  const pk = await query<{ name: string }>(
    db,
    `SELECT a.attname::text AS name FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)`,
    [qt(table)],
  );
  const keyColumns = pk.map((r) => r.name);

  // For each non-primary unique index, one column we can temporarily move aside so rows can swap values.
  const uniques = await query<{ cols: string[]; types: string[] }>(
    db,
    `SELECT array_agg(a.attname::text ORDER BY a.attnum) AS cols, array_agg(format_type(a.atttypid, a.atttypmod) ORDER BY a.attnum) AS types
       FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass AND i.indisunique AND NOT i.indisprimary
      GROUP BY i.indexrelid`,
    [qt(table)],
  );
  const parkColumns: TableMeta["parkColumns"] = [];
  for (const u of uniques) {
    const intIdx = u.cols.findIndex((c, i) => u.types[i] === "integer" && !keyColumns.includes(c));
    const textIdx = u.cols.findIndex(
      (c, i) => u.types[i] === "text" && !keyColumns.includes(c) && !c.endsWith("Id"),
    );
    if (intIdx >= 0) parkColumns.push({ column: u.cols[intIdx], kind: "int" });
    else if (textIdx >= 0) parkColumns.push({ column: u.cols[textIdx], kind: "text" });
  }
  return { keyColumns, columns: cols.map((c) => c.name), parkColumns };
}

async function readRows(db: Db, table: Table, meta: TableMeta): Promise<Map<string, Row>> {
  if (!(await tableExists(db, table))) return new Map();
  const keyExpr = meta.keyColumns.map((c) => `t.${q(c)}::text`).join(", ");
  const rows = await query<{ keys: string[]; hash: string; text: string }>(
    db,
    `SELECT ARRAY[${keyExpr}] AS keys, md5(to_jsonb(t)::text) AS hash, to_jsonb(t)::text AS text FROM ${qt(table)} t`,
  );
  const map = new Map<string, Row>();
  for (const r of rows) {
    const key = r.keys.join("|");
    map.set(key, { key, keyValues: r.keys, hash: r.hash, text: r.text, json: JSON.parse(r.text) });
  }
  return map;
}

interface FkIn {
  table: string;
  columns: string[];
  action: string;
}
/** Foreign keys INTO each games table, to say what removing a row takes with it. */
async function incomingKeys(db: Db): Promise<Map<string, FkIn[]>> {
  const rows = await query<{ table: string; ref_table: string; action: string; cols: string[] }>(
    db,
    `SELECT c.conrelid::regclass::text AS table, c.confrelid::regclass::text AS ref_table, c.confdeltype::text AS action,
            ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n ORDER BY k.o) AS cols
       FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'games'::regnamespace`,
  );
  const strip = (t: string) => t.replace(/^games\./, "").replace(/"/g, "");
  const incoming = new Map<string, FkIn[]>();
  for (const r of rows) {
    const list = incoming.get(strip(r.ref_table)) ?? [];
    list.push({ table: strip(r.table), columns: r.cols, action: r.action });
    incoming.set(strip(r.ref_table), list);
  }
  return incoming;
}

// ── main ──────────────────────────────────────────────────────────────────────

const LABEL_COLUMNS = ["title", "name", "question", "slug", "label", "prompt", "puzzleDate"];

async function main() {
  const args = process.argv.slice(2);
  const [from, to] = args.filter((a) => !a.startsWith("--")) as EnvName[];
  const apply = args.includes("--apply");
  if (!from || !to || !ENVS.includes(from) || !ENVS.includes(to) || from === to)
    fail(
      `Usage: promote -- <from> <to> [--apply] [--confirm-production]\n  where <from> and <to> are different values of: ${ENVS.join(", ")}`,
    );
  if (apply && to === "production" && !args.includes("--confirm-production"))
    fail("Applying to production also needs --confirm-production.");

  const fromUrl = resolveUrl(from);
  const toUrl = resolveUrl(to);
  if (hostOf(fromUrl) === hostOf(toUrl))
    fail(`${from} and ${to} point at the same database (${hostOf(fromUrl)}). Check your secrets.`);
  console.log(
    `Games promotion: ${from} (${hostOf(fromUrl)}) → ${to} (${hostOf(toUrl)})${apply ? "" : "  [dry run]"}`,
  );

  const source = new pg.Client({ connectionString: fromUrl });
  const target = new pg.Client({ connectionString: toUrl });
  await Promise.all([source.connect(), target.connect()]);
  try {
    const [sm, tm] = await Promise.all([migrations(source), migrations(target)]);
    const behind = sm.filter((m) => !tm.includes(m));
    const ahead = tm.filter((m) => !sm.includes(m));
    // A dry run (a release preview) may compare against a target that is only behind: it gets the
    // release's migrations when CI deploys. Applying always needs both on the same migrations.
    const previewBehind = !apply && !ahead.length && behind.length > 0;
    if (previewBehind) {
      console.log(
        `Note: ${to} hasn't had these migrations yet (CI applies them on deploy): ${behind.join(", ")}.\nDry run only; tables whose columns they change are left out of this comparison.`,
      );
    } else if (behind.length || ahead.length) {
      fail(
        `The two databases are on different games migrations, so content can't be compared safely.\n${behind.length ? `  Not yet applied to ${to}: ${behind.join(", ")}\n` : ""}${ahead.length ? `  Not applied to ${from}: ${ahead.join(", ")}\n` : ""}  Let CI migrate the branch (or run prisma migrate deploy), then try again.`,
      );
    }

    const metas = new Map<Table, TableMeta>();
    const rows = new Map<Table, { source: Map<string, Row>; target: Map<string, Row> }>();
    const diff = new Map<Table, TableDiff>();
    const empty = (t: Table) => {
      rows.set(t, { source: new Map(), target: new Map() });
      diff.set(t, { inserts: [], updates: [], deletes: [] });
    };
    for (const table of CONTENT_TABLES) {
      const inTarget = await tableExists(target, table);
      if (!inTarget && !previewBehind) fail(`"${table}" doesn't exist in ${to}; migrate it first.`);
      const meta = await tableMeta(inTarget ? target : source, table);
      metas.set(table, meta);
      const sourceMeta = await tableMeta(source, table);
      if (meta.columns.join(",") !== sourceMeta.columns.join(",")) {
        if (!previewBehind) fail(`Column mismatch in "${table}" between ${from} and ${to}.`);
        console.log(
          `Skipping "${table}" in this dry run: its columns change in a pending migration.`,
        );
        empty(table);
        continue;
      }
      const [s, t] = await Promise.all([
        readRows(source, table, meta),
        readRows(target, table, meta),
      ]);
      rows.set(table, { source: s, target: t });
      diff.set(table, withoutOwnedDays(table, diffRows(s, t)));
    }

    // A row the target still points at (a hole on a day that is already playable there, a question with
    // guesses) can't be removed: the foreign key would block the whole promotion. Keep it, and say so.
    const incoming = await incomingKeys(target);
    const keptInUse: string[] = [];
    const keptKeys = new Set<string>();
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (const table of CONTENT_TABLES) {
        const d = diff.get(table) as TableDiff;
        if (!d.deletes.length) continue;
        for (const ref of incoming.get(table) ?? []) {
          if (ref.columns.length !== 1 || (ref.action !== "r" && ref.action !== "a")) continue;
          const col = ref.columns[0];
          let used: Set<string>;
          if ((CONTENT_TABLES as readonly string[]).includes(ref.table)) {
            const referrerDeletes = new Set(
              (diff.get(ref.table as Table) as TableDiff).deletes.map((r) => r.key),
            );
            used = new Set(
              [...(rows.get(ref.table as Table) as { target: Map<string, Row> }).target.values()]
                .filter((r) => !referrerDeletes.has(r.key))
                .map((r) => String(r.json[col])),
            );
          } else {
            const ids = d.deletes.map((r) => r.keyValues[0]);
            const found = await query<{ v: string }>(
              target,
              `SELECT DISTINCT ${q(col)}::text AS v FROM ${qt(ref.table)} WHERE ${q(col)}::text = ANY($1::text[])`,
              [ids],
            );
            used = new Set(found.map((r) => r.v));
          }
          const kept = d.deletes.filter((r) => used.has(r.keyValues[0]));
          if (!kept.length) continue;
          for (const r of kept) keptKeys.add(`${table}|${r.key}`);
          d.deletes = d.deletes.filter((r) => !used.has(r.keyValues[0]));
          keptInUse.push(
            `${table} ${kept.map((r) => r.key).join(", ")} (still used by ${ref.table})`,
          );
          changed = true;
        }
      }
      if (!changed) break;
    }

    // ── summary ──
    const label = (row: Row) => {
      const col = LABEL_COLUMNS.find((c) => typeof row.json[c] === "string" && row.json[c]);
      const text = col ? String(row.json[col]).replace(/\s+/g, " ") : "";
      return `${row.key}${text ? `  "${text.length > 60 ? `${text.slice(0, 57)}...` : text}"` : ""}`;
    };
    const deleteImpact: string[] = [];
    console.log("");
    for (const table of CONTENT_TABLES) {
      const d = diff.get(table) as TableDiff;
      if (!(d.inserts.length + d.updates.length + d.deletes.length)) continue;
      console.log(
        `${table}: ${d.inserts.length} new, ${d.updates.length} changed, ${d.deletes.length} removed`,
      );
      const MAX = 40;
      const more = (n: number) => n > MAX && console.log(`    … and ${n - MAX} more`);
      for (const r of d.inserts.slice(0, MAX)) console.log(`  + ${label(r)}`);
      more(d.inserts.length);
      for (const u of d.updates.slice(0, MAX)) {
        const changed = Object.keys({ ...u.from.json, ...u.to.json }).filter(
          (k) =>
            k !== "updatedAt" && JSON.stringify(u.from.json[k]) !== JSON.stringify(u.to.json[k]),
        );
        console.log(`  ~ ${label(u.to)}  [${changed.join(", ") || "updatedAt only"}]`);
      }
      more(d.updates.length);
      for (const r of d.deletes.slice(0, MAX)) console.log(`  - ${label(r)}`);
      more(d.deletes.length);

      // What deleting these rows takes with it in the target (guesses, answers, ...).
      const meta = metas.get(table) as TableMeta;
      if (d.deletes.length && meta.keyColumns.length === 1) {
        const ids = d.deletes.map((r) => r.keyValues[0]);
        for (const ref of incoming.get(table) ?? []) {
          if (ref.columns.length !== 1) continue;
          const [{ n }] = await query<{ n: number }>(
            target,
            `SELECT count(*)::int AS n FROM ${qt(ref.table)} WHERE ${q(ref.columns[0])} = ANY($1::text[])`,
            [ids],
          );
          if (!n) continue;
          const what =
            {
              c: "deleted with them",
              n: "unlinked (set to null)",
              r: "BLOCK the delete",
              a: "BLOCK the delete",
              d: "set to default",
            }[ref.action] ?? ref.action;
          deleteImpact.push(
            `  ${n} ${ref.table} row(s) referencing removed ${table} rows would be ${what}`,
          );
        }
      }
    }
    for (const k of keptInUse) console.log(`  = kept (in use in ${to}): ${k}`);
    const changes = totalChanges(diff);
    if (!changes) {
      console.log(`No content differences: ${to} already matches ${from}.`);
      return;
    }
    if (deleteImpact.length) {
      console.log(`\nRemovals also affect existing data in ${to}:`);
      for (const l of deleteImpact) console.log(l);
    }

    // ── the SQL file ──
    const stmts = buildStatements(diff, metas);
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
    mkdirSync("content-releases", { recursive: true });
    const file = join("content-releases", `${stamp}-games-${from}-to-${to}.sql`);
    const counts = CONTENT_TABLES.map((t) => {
      const d = diff.get(t) as TableDiff;
      return d.inserts.length + d.updates.length + d.deletes.length
        ? `--   ${t}: +${d.inserts.length} ~${d.updates.length} -${d.deletes.length}`
        : null;
    }).filter(Boolean);
    const header = [
      `-- Games content promotion ${from} → ${to}, generated ${new Date().toISOString()}`,
      `-- Source ${hostOf(fromUrl)}, target ${hostOf(toUrl)}. Runs as one transaction; refuses to apply`,
      "-- if any row it updates or deletes changed after generation.",
      ...counts,
      "",
      "BEGIN;",
      "",
    ].join("\n");
    writeFileSync(file, `${header + stmts.join("\n\n")}\n\nCOMMIT;\n`);
    console.log(`\n${changes} change(s). SQL written to ${file}`);

    if (!apply) {
      console.log(
        `Dry run: nothing changed. Review the file, then rerun with --apply${to === "production" ? " --confirm-production" : ""}.`,
      );
      return;
    }

    // ── apply ──
    try {
      await target.query("BEGIN");
      for (const s of stmts.filter((x) => !x.startsWith("-- "))) await target.query(s);
      await target.query("COMMIT");
    } catch (err) {
      await target.query("ROLLBACK").catch(() => undefined);
      throw err;
    }
    console.log(`Applied to ${to}.`);

    // Re-compare: the target should now match the source for every content table.
    let remaining = 0;
    for (const table of CONTENT_TABLES) {
      const meta = metas.get(table) as TableMeta;
      const [s, t] = await Promise.all([
        readRows(source, table, meta),
        readRows(target, table, meta),
      ]);
      for (const [k, r] of s) if (!ownedDay(table, r) && t.get(k)?.hash !== r.hash) remaining++;
      for (const [k, r] of t)
        if (!s.has(k) && !ownedDay(table, r) && !keptKeys.has(`${table}|${k}`)) remaining++;
    }
    console.log(
      remaining === 0
        ? `Verified: ${to} content now matches ${from}.`
        : `⚠ ${remaining} difference(s) remain; rerun to see them (the source may have changed during the run).`,
    );
  } finally {
    await Promise.all([source.end(), target.end()]);
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
