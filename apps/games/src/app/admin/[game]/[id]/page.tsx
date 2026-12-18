import {
  BOX_PLOT_REJECT_REASONS,
  DOODLE_REJECT_REASONS,
  PUTTY_REJECT_REASONS,
} from "@stoutalligator/engine/db";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminPreview } from "@/components/AdminPreview";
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
