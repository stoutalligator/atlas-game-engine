import { describe, expect, it } from "vitest";

import {
  type Row,
  type Table,
  type TableDiff,
  type TableMeta,
  buildStatements,
  diffRows,
  inBatches,
  ownedDay,
  totalChanges,
  withoutOwnedDays,
} from "./promote.js";

const row = (key: string, json: Record<string, unknown>, hash = key): Row => ({
  key,
  keyValues: [key],
  hash,
  json,
  text: JSON.stringify(json),
});
const map = (...rows: Row[]) => new Map(rows.map((r) => [r.key, r]));
const now = new Date("2026-12-17T10:00:00Z");

describe("diffRows", () => {
  it("finds new, changed and removed rows", () => {
    const d = diffRows(
      map(row("a", {}, "1"), row("b", {}, "2"), row("c", {}, "3")),
      map(row("b", {}, "2"), row("c", {}, "x"), row("d", {}, "4")),
    );
    expect(d.inserts.map((r) => r.key)).toEqual(["a"]);
    expect(d.updates.map((u) => u.to.key)).toEqual(["c"]);
    expect(d.deletes.map((r) => r.key)).toEqual(["d"]);
  });
});

describe("days a database owns", () => {
  it("keeps today and tomorrow, and anything earlier, for the database itself", () => {
    expect(ownedDay("PuttySchedule", row("x", { puzzleDate: "2026-12-18" }), now)).toBe(true);
    expect(ownedDay("PuttySchedule", row("x", { puzzleDate: "2026-12-01" }), now)).toBe(true);
    expect(ownedDay("PuttySchedule", row("x", { puzzleDate: "2026-12-19" }), now)).toBe(false);
  });

  it("only applies to schedule tables", () => {
    expect(ownedDay("PuttyHole", row("x", { puzzleDate: "2020-01-01" }), now)).toBe(false);
  });

  it("filters inserts, updates and deletes alike", () => {
    const d: TableDiff = {
      inserts: [row("a", { puzzleDate: "2026-12-18" }), row("b", { puzzleDate: "2026-12-25" })],
      updates: [
        {
          from: row("c", { puzzleDate: "2026-12-17" }),
          to: row("c", { puzzleDate: "2026-12-17" }),
        },
      ],
      deletes: [row("d", { puzzleDate: "2026-12-10" }), row("e", { puzzleDate: "2027-01-02" })],
    };
    const f = withoutOwnedDays("DoodleSchedule", d, now);
    expect(f.inserts.map((r) => r.key)).toEqual(["b"]);
    expect(f.updates).toEqual([]);
    expect(f.deletes.map((r) => r.key)).toEqual(["e"]);
  });
});

describe("buildStatements", () => {
  const metas = new Map<Table, TableMeta>();
  const diff = new Map<Table, TableDiff>();
  const none: TableDiff = { inserts: [], updates: [], deletes: [] };
  for (const t of [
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
  ] as Table[]) {
    metas.set(t, { keyColumns: ["id"], columns: ["id", "label"], parkColumns: [] });
    diff.set(t, none);
  }
  diff.set("PuttyHole", {
    inserts: [row("new", { id: "new", label: "it's" })],
    updates: [
      {
        from: row("old", { id: "old", label: "a" }, "h1"),
        to: row("old", { id: "old", label: "b" }, "h2"),
      },
    ],
    deletes: [row("gone", { id: "gone", label: "z" })],
  });

  it("guards, writes and checks, all inside the games schema", () => {
    const sql = buildStatements(diff, metas).join("\n");
    expect(sql).toContain('INSERT INTO "games"."PuttyHole"');
    expect(sql).toContain('UPDATE "games"."PuttyHole" AS t SET "label" = r."label"');
    expect(sql).toContain('DELETE FROM "games"."PuttyHole"');
    expect(sql).toContain("promote: % of 2 PuttyHole rows changed");
    expect(sql).toContain("rows do not match the source after applying");
    expect(sql).not.toMatch(/FROM "PuttyHole"|INTO "PuttyHole"/); // never the unqualified (public) table
    expect(totalChanges(diff)).toBe(3);
  });

  it("escapes quotes in the row data", () => {
    expect(buildStatements(diff, metas).join("\n")).toContain("it's");
  });

  it("splits big changes into batches", () => {
    expect(inBatches(Array.from({ length: 1201 }, (_, i) => i)).map((b) => b.length)).toEqual([
      500, 500, 201,
    ]);
  });
});
