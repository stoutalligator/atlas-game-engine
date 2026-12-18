// The pure half of the content promotion (scripts/promote.ts): which rows differ, which days a
// database owns, and the SQL that makes the target match the source. No database access here, so
// it can be tested on its own.

/** The engine's content tables, parents before children. Deletes run in reverse. */
export const CONTENT_TABLES = [
  "PuttyHole",
  "PuttySchedule",
  "PuttyHoleReport",
  "BoxPlotSource",
  "BoxPlotVariant",
  "BoxPlotSchedule",
  "DoodleSource",
  "DoodleVariant",
  "DoodleSchedule",
  "BlackSwanBank",
  "BlackSwanEntity",
  "BlackSwanQuestion",
  "BlackSwanQuestionAnswer",
  "BlackSwanSchedule",
  "WordWebDay",
  "WordWebEvergreen",
] as const;
export type Table = (typeof CONTENT_TABLES)[number];

/**
 * The games schema's player and account data: plays, saves, submissions, guesses, voyages, settings,
 * passes and purchases. Each environment keeps its own; promotion never reads or writes these tables.
 * Every model in prisma/schema.prisma must be in exactly one of the two lists (promote.test.ts checks),
 * so a new table can't be promoted by accident or forgotten.
 */
export const PLAYER_TABLES = [
  "DoodleSubmission",
  "BlackSwanGuess",
  "SeafarerVoyage",
  "DailyGameSetting",
  "DailyGamePlay",
  "DailyGameSave",
  "GamesPass",
  "GamesPassPurchase",
] as const;

/** Tables that hold one row per puzzle day; each database owns the days that are already playable. */
export const SCHEDULE_TABLES: readonly Table[] = [
  "PuttySchedule",
  "BoxPlotSchedule",
  "DoodleSchedule",
  "BlackSwanSchedule",
  "WordWebDay",
];

export const SCHEMA = "games";

export interface Row {
  key: string;
  keyValues: string[];
  hash: string;
  json: Record<string, unknown>;
  text: string;
}
export interface TableMeta {
  keyColumns: string[];
  columns: string[];
  parkColumns: { column: string; kind: "int" | "text" }[];
}
export interface TableDiff {
  inserts: Row[];
  updates: { from: Row; to: Row }[];
  deletes: Row[];
}

export const q = (ident: string) => `"${ident.replace(/"/g, '""')}"`;
export const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;
/** A games-schema table, quoted and qualified. */
export const qt = (table: string) => `${q(SCHEMA)}.${q(table)}`;

/** Rows per statement when applying: one per row would outlast the transaction when Outlier's banks change. */
export const BATCH = 500;
export const inBatches = <T>(rows: T[]): T[][] =>
  Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) =>
    rows.slice(i * BATCH, (i + 1) * BATCH),
  );

export function dollarQuote(text: string): string {
  for (let i = 0; ; i++) {
    const tag = i === 0 ? "$cp$" : `$cp${i}$`;
    if (!text.includes(tag)) return `${tag}${text}${tag}`;
  }
}
const jsonRows = (rows: Row[]) => `${dollarQuote(`[${rows.map((r) => r.text).join(",")}]`)}::jsonb`;

/** What to insert, update and delete in the target so it matches the source. */
export function diffRows(source: Map<string, Row>, target: Map<string, Row>): TableDiff {
  const inserts = [...source.values()].filter((r) => !target.has(r.key));
  const updates = [...source.values()]
    .filter((r) => target.has(r.key) && target.get(r.key)?.hash !== r.hash)
    .map((r) => ({ from: target.get(r.key) as Row, to: r }));
  const deletes = [...target.values()].filter((r) => !source.has(r.key));
  return { inserts, updates, deletes };
}

/**
 * Puzzle days are planned the first time they are playable (or by the pipeline from the day after
 * tomorrow), so each database owns the days that have been playable there: only days further out than
 * any time zone can reach are promoted.
 */
export function ownedDay(table: Table, row: Row, now = new Date()): boolean {
  if (!SCHEDULE_TABLES.includes(table)) return false;
  const last = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  return String(row.json.puzzleDate) <= last;
}

/** Drops the changes a database must keep for itself (see ownedDay). */
export function withoutOwnedDays(table: Table, d: TableDiff, now = new Date()): TableDiff {
  return {
    inserts: d.inserts.filter((r) => !ownedDay(table, r, now)),
    updates: d.updates.filter((u) => !ownedDay(table, u.to, now)),
    deletes: d.deletes.filter((r) => !ownedDay(table, r, now)),
  };
}

export const totalChanges = (diff: Map<Table, TableDiff>) =>
  [...diff.values()].reduce(
    (n, d) => n + d.inserts.length + d.updates.length + d.deletes.length,
    0,
  );

/**
 * The statements that make the target match the source, in order: guards (the rows being changed are
 * still as they were), park unique values so rows can swap them, inserts, updates, deletes, and a final
 * check that every new or changed row matches. They run as one transaction.
 */
export function buildStatements(
  diff: Map<Table, TableDiff>,
  metas: Map<Table, TableMeta>,
): string[] {
  const stmts: string[] = [];
  const get = (t: Table) => diff.get(t) as TableDiff;
  const meta = (t: Table) => metas.get(t) as TableMeta;
  const comment = (s: string) => stmts.push(`-- ${s}`);

  comment(
    "Guard: every row this file updates or deletes must still be exactly as it was when generated.",
  );
  for (const table of CONTENT_TABLES) {
    const guarded = [...get(table).updates.map((u) => u.from), ...get(table).deletes];
    if (!guarded.length) continue;
    const tuple = meta(table)
      .keyColumns.map((c) => `t.${q(c)}::text`)
      .join(", ");
    const values = guarded
      .map((r) => `(${[...r.keyValues, r.hash].map(lit).join(", ")})`)
      .join(",\n    ");
    stmts.push(
      `DO $guard$ DECLARE n int; BEGIN\n  SELECT count(*) INTO n FROM ${qt(table)} t\n   WHERE (${tuple}, md5(to_jsonb(t)::text)) IN (VALUES\n    ${values});\n  IF n <> ${guarded.length} THEN\n    RAISE EXCEPTION 'promote: % of ${guarded.length} ${table} rows changed in this database since the file was generated; regenerate it', ${guarded.length} - n;\n  END IF;\nEND $guard$;`,
    );
  }

  comment(
    "Move unique values of rows being updated or removed out of the way, so rows can swap them.",
  );
  let park = 0;
  for (const table of CONTENT_TABLES) {
    const m = meta(table);
    if (!m.parkColumns.length || m.keyColumns.length !== 1) continue;
    const key = q(m.keyColumns[0]);
    const sets = m.parkColumns.map((p, i) =>
      p.kind === "int"
        ? `${q(p.column)} = -(1000000 + v.n * ${m.parkColumns.length} + ${i})`
        : `${q(p.column)} = '__promote__' || t.${key}`,
    );
    const d = get(table);
    for (const batch of inBatches([...d.updates.map((u) => u.from), ...d.deletes])) {
      const values = batch.map((r) => `(${lit(r.keyValues[0])}, ${++park})`).join(", ");
      stmts.push(
        `UPDATE ${qt(table)} AS t SET ${sets.join(", ")} FROM (VALUES ${values}) v(k, n) WHERE t.${key}::text = v.k;`,
      );
    }
  }

  comment(`New rows (parents first), ${BATCH} per statement.`);
  for (const table of CONTENT_TABLES)
    for (const batch of inBatches(get(table).inserts))
      stmts.push(
        `INSERT INTO ${qt(table)} SELECT * FROM jsonb_populate_recordset(NULL::${qt(table)}, ${jsonRows(batch)});`,
      );

  comment(`Changed rows, ${BATCH} per statement.`);
  for (const table of CONTENT_TABLES) {
    const m = meta(table);
    const sets = m.columns
      .filter((c) => !m.keyColumns.includes(c))
      .map((c) => `${q(c)} = r.${q(c)}`);
    if (!sets.length) continue;
    const where = m.keyColumns.map((c) => `t.${q(c)} = r.${q(c)}`).join(" AND ");
    for (const batch of inBatches(get(table).updates.map((u) => u.to)))
      stmts.push(
        `UPDATE ${qt(table)} AS t SET ${sets.join(", ")} FROM jsonb_populate_recordset(NULL::${qt(table)}, ${jsonRows(batch)}) r WHERE ${where};`,
      );
  }

  comment(`Removed rows (children first), ${BATCH} per statement.`);
  for (const table of [...CONTENT_TABLES].reverse()) {
    const keys = meta(table)
      .keyColumns.map((c) => `${q(c)}::text`)
      .join(", ");
    for (const batch of inBatches(get(table).deletes))
      stmts.push(
        `DELETE FROM ${qt(table)} WHERE (${keys}) IN (VALUES ${batch.map((r) => `(${r.keyValues.map(lit).join(", ")})`).join(", ")});`,
      );
  }

  comment("Check: every new or changed row now matches the source exactly.");
  for (const table of CONTENT_TABLES) {
    const expected = [...get(table).inserts, ...get(table).updates.map((u) => u.to)];
    if (!expected.length) continue;
    const tuple = meta(table)
      .keyColumns.map((c) => `t.${q(c)}::text`)
      .join(", ");
    const values = expected
      .map((r) => `(${[...r.keyValues, r.hash].map(lit).join(", ")})`)
      .join(",\n    ");
    stmts.push(
      `DO $check$ DECLARE n int; BEGIN\n  SELECT count(*) INTO n FROM ${qt(table)} t\n   WHERE (${tuple}, md5(to_jsonb(t)::text)) IN (VALUES\n    ${values});\n  IF n <> ${expected.length} THEN RAISE EXCEPTION 'promote: ${table} rows do not match the source after applying'; END IF;\nEND $check$;`,
    );
  }
  return stmts;
}
