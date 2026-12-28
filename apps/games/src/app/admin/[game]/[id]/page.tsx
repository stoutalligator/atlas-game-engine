import {
  BOX_PLOT_REJECT_REASONS,
  DOODLE_REJECT_REASONS,
  PUTTY_REJECT_REASONS,
} from "@stoutalligator/engine/db";
import { puttyCourse } from "@stoutalligator/engine/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminPreview } from "@/components/AdminPreview";
import { ApproveCourse } from "@/components/ApproveCourse";
import { ReviewButtons } from "@/components/ReviewButtons";
import { isReviewGame, requireAdmin } from "@/lib/admin";
import { gamesDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ReviewItemPage({
  params,
}: { params: Promise<{ game: string; id: string }> }) {
  await requireAdmin();
  const { game, id: rawId } = await params;
  const id = decodeURIComponent(rawId);
  if (!isReviewGame(game)) notFound();
  if (game === "putty" && /^\d{4}-\d{2}-\d{2}$/.test(id)) return <PuttyDayReview date={id} />;
  const today = new Date().toISOString().slice(0, 10);

  let preview: React.ReactNode = null;
  let status = "";
  let reasons: readonly { key: string; label: string }[] = [];
  let title = id;
  if (game === "putty") {
    const hole = await gamesDb.puttyHole.findUnique({ where: { id } });
    if (!hole) notFound();
    status = hole.status;
    reasons = PUTTY_REJECT_REASONS;
    title = `Putty hole ${hole.puzzleDate} #${hole.variant} (${hole.feature}, par ${hole.par})`;
    preview = <AdminPreview game="putty" date={hole.puzzleDate} variant={hole.variant} />;
  } else if (game === "box-plot") {
    const v = await gamesDb.boxPlotVariant.findUnique({ where: { id } });
    if (!v) notFound();
    status = v.status;
    reasons = BOX_PLOT_REJECT_REASONS;
    title = `Box Plot ${v.id} (${v.kind}, ${v.difficulty})`;
    preview = <AdminPreview game="box-plot" date={today} picture={v.picture} />;
  } else {
    const v = await gamesDb.doodleVariant.findUnique({ where: { id }, include: { source: true } });
    if (!v) notFound();
    status = v.status;
    reasons = DOODLE_REJECT_REASONS;
    title = `Doodle: ${v.source.title} (${v.difficulty})`;
    preview = <AdminPreview game="doodle" variantId={v.id} date={today} />;
  }

  return (
    <>
      <p>
        <Link href={`/admin/${game}`}>Back to the list</Link>
      </p>
      <h1>{title}</h1>
      <p className="muted">Status: {status}. Playing it here records nothing.</p>
      {preview}
      {status === "draft" ? (
        <ReviewButtons game={game} id={id} reasons={reasons} next={`/admin/${game}`} />
      ) : (
        <p className="notice">Already {status}; only drafts can be reviewed here.</p>
      )}
    </>
  );
}

/** A date's holes played as one course: for each place the approved hole, or the draft nearest par. */
async function PuttyDayReview({ date }: { date: string }) {
  const rows = await gamesDb.puttyHole.findMany({
    where: { puzzleDate: date, status: { in: ["draft", "approved"] } },
    orderBy: { variant: "asc" },
  });
  if (!rows.length) notFound();
  const order = puttyCourse([], date);
  // (The default course has one hole for each place, 12 variants apart.)
  const picks = [...order]
    .sort((a, b) => a - b)
    .map((from) => {
      const here = rows.filter((r) => r.variant >= from && r.variant < from + 12);
      const approved = here.filter((r) => r.status === "approved");
      const off = (r: (typeof rows)[number]) => Math.abs(r.botMean - r.par);
      return (approved.length ? approved : here).sort((a, b) => off(a) - off(b))[0] ?? null;
    });
  const drafts = picks.flatMap((p) => (p?.status === "draft" ? [p.id] : []));
  const missing = picks.some((p) => !p);
  return (
    <>
      <p>
        <Link href="/admin/putty">Back to the list</Link>
      </p>
      <h1>Putty, {date}</h1>
      <ul>
        {picks.map(
          (p) =>
            p && (
              <li key={p.id}>
                <Link href={`/admin/putty/${encodeURIComponent(p.id)}`}>#{p.variant}</Link>{" "}
                {p.feature}, par {p.par} <span className="muted">{p.status}</span>
              </li>
            ),
        )}
      </ul>
      <p className="muted">
        Playing them here records nothing. To reject a hole, open it by itself.
        {missing && " A hole with nothing suggested yet plays the engine's default."}
      </p>
      <AdminPreview
        game="putty-course"
        date={date}
        variants={picks.map((p, i) => p?.variant ?? i * 12)}
      />
      {drafts.length ? (
        <ApproveCourse ids={drafts} next="/admin/putty" />
      ) : (
        <p className="notice">Every hole here is already approved.</p>
      )}
    </>
  );
}
