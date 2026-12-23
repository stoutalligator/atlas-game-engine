import Link from "next/link";
import { notFound } from "next/navigation";

import { REVIEW_TITLES, isReviewGame, requireAdmin } from "@/lib/admin";
import { gamesDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ReviewListPage({ params }: { params: Promise<{ game: string }> }) {
  await requireAdmin();
  const { game } = await params;
  if (!isReviewGame(game)) notFound();

  const items: { id: string; label: string; detail: string }[] =
    game === "putty"
      ? (
          await gamesDb.puttyHole.findMany({
            where: { status: "draft" },
            orderBy: [{ puzzleDate: "asc" }, { variant: "asc" }],
            take: 100,
          })
        ).map((h) => ({
          id: h.id,
          label: `${h.puzzleDate} #${h.variant}`,
          detail: `${h.feature}, par ${h.par}`,
        }))
      : game === "box-plot"
        ? (
            await gamesDb.boxPlotVariant.findMany({
              where: { status: "draft" },
              orderBy: { createdAt: "asc" },
              take: 100,
            })
          ).map((v) => ({
            id: v.id,
            label: v.id,
            detail: `${v.kind}, ${v.difficulty}, ${v.size}x${v.size}`,
          }))
        : (
            await gamesDb.doodleVariant.findMany({
              where: { status: "draft" },
              orderBy: { createdAt: "asc" },
              take: 100,
              include: { source: { select: { title: true, category: true } } },
            })
          ).map((v) => ({
            id: v.id,
            label: v.source.title,
            detail: `${v.source.category}, ${v.difficulty}`,
          }));

  // Putty: a day's three holes can be played, and approved, together.
  const days = game === "putty" ? [...new Set(items.map((i) => i.id.slice(0, 10)))] : [];

  return (
    <>
      <p>
        <Link href="/admin">Admin</Link>
      </p>
      <h1>{REVIEW_TITLES[game]}: drafts</h1>
      {days.length > 0 && (
        <>
          <h2>Whole days</h2>
          <ul>
            {days.map((d) => (
              <li key={d}>
                <Link href={`/admin/putty/${d}`}>Play all of {d}</Link>
              </li>
            ))}
          </ul>
          <h2>One hole at a time</h2>
        </>
      )}
      {items.length === 0 ? (
        <p className="muted">Nothing waiting.</p>
      ) : (
        <ul>
          {items.map((i) => (
            <li key={i.id}>
              <Link href={`/admin/${game}/${encodeURIComponent(i.id)}`}>{i.label}</Link>{" "}
              <span className="muted">{i.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">Showing up to 100, oldest first.</p>
    </>
  );
}
