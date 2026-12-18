"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { reviewDraft } from "@/app/admin/actions";

export function ReviewButtons({
  game,
  id,
  reasons,
  next,
}: {
  game: string;
  id: string;
  reasons: readonly { key: string; label: string }[];
  /** Where to go after deciding. */
  next: string;
}) {
  const router = useRouter();
  const [reason, setReason] = useState(reasons[0]?.key ?? "other");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    const res = await reviewDraft({ game, id, decision, reason, note });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? "Failed.");
    router.push(next);
    router.refresh();
  }

  return (
    <div className="panel">
      <h2>Review</h2>
      <div style={{ display: "grid", gap: ".5rem", maxWidth: "26rem" }}>
        <label>
          Reason (for a rejection){" "}
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {reasons.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <textarea
          placeholder="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
        />
        {error && <p className="error">{error}</p>}
        <div style={{ display: "flex", gap: ".5rem" }}>
          <button type="button" disabled={busy} onClick={() => decide("approve")}>
            Approve
          </button>
          <button type="button" disabled={busy} onClick={() => decide("reject")}>
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
