import { loadWordWebQueue, wordWebQueueStatus } from "@stoutalligator/engine/db";
import { THREE_HOLES_EPOCH } from "@stoutalligator/engine/server";
import Link from "next/link";

import { REVIEW_GAMES, REVIEW_TITLES, requireAdmin } from "@/lib/admin";
import { gamesDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const today = () => new Date().toISOString().slice(0, 10);

export default async function AdminPage() {
  await requireAdmin();
  const from = today();
  const [putty, box, doodle, puttySched, boxSched, doodleSched, outlierSched, wordweb] =
    await Promise.all([
      gamesDb.puttyHole.count({ where: { status: "draft" } }),
      gamesDb.boxPlotVariant.count({ where: { status: "draft" } }),
      gamesDb.doodleVariant.count({ where: { status: "draft" } }),
      gamesDb.puttySchedule.findMany({
        where: { puzzleDate: { gte: from } },
        select: { puzzleDate: true, secondId: true, thirdId: true },
      }),
      gamesDb.boxPlotSchedule.findMany({
        where: { puzzleDate: { gte: from } },
        select: { puzzleDate: true },
      }),
      gamesDb.doodleSchedule.findMany({
        where: { puzzleDate: { gte: from } },
        select: { puzzleDate: true },
      }),
      gamesDb.blackSwanSchedule.findMany({
        where: { puzzleDate: { gte: from } },
        distinct: ["puzzleDate"],
        select: { puzzleDate: true },
      }),
      loadWordWebQueue(gamesDb),
    ]);
  const drafts = { putty, "box-plot": box, doodle } as const;
  const ww = wordWebQueueStatus(wordweb.queue, wordweb.errors);

  const days = Array.from({ length: 14 }, (_, i) =>
    new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10),
  );
  const rows: { name: string; have: Set<string> }[] = [
    {
      name: "Putty",
      have: new Set(
        // (A day of three holes is planned once all three are.)
        puttySched
          .filter((r) => r.puzzleDate < THREE_HOLES_EPOCH || (r.secondId && r.thirdId))
          .map((r) => r.puzzleDate),
      ),
    },
    { name: "Box Plot", have: new Set(boxSched.map((r) => r.puzzleDate)) },
    { name: "Doodle", have: new Set(doodleSched.map((r) => r.puzzleDate)) },
    { name: "Outlier", have: new Set(outlierSched.map((r) => r.puzzleDate)) },
    { name: "Word Web", have: new Set(Object.keys(wordweb.queue.days)) },
  ];

  return (
    <>
      <h1>Admin</h1>
      <section className="panel">
        <h2>Drafts waiting for review</h2>
        <ul>
          {REVIEW_GAMES.map((g) => (
            <li key={g}>
              <Link href={`/admin/${g}`}>{REVIEW_TITLES[g]}</Link>: {drafts[g]} draft
              {drafts[g] === 1 ? "" : "s"}
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Schedule, next 14 days</h2>
        <p className="muted">
          A filled day is scheduled; a blank one falls back to the game&apos;s default for that day.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="sched">
            <thead>
              <tr>
                <th />
                {days.map((d) => (
                  <th key={d}>{d.slice(5)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th>{r.name}</th>
                  {days.map((d) => (
                    <td key={d} className={r.have.has(d) ? "yes" : "no"}>
                      {r.have.has(d) ? "●" : "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Word Web queue</h2>
        <p>
          {ww.daysAhead} day{ww.daysAhead === 1 ? "" : "s"} queued ahead
          {ww.through ? `, through ${ww.through}` : ""}; {ww.evergreen} evergreen puzzle
          {ww.evergreen === 1 ? "" : "s"} in stock.
        </p>
        {ww.errors.length > 0 && <p className="error">{ww.errors.length} queue problem(s).</p>}
      </section>
    </>
  );
}
