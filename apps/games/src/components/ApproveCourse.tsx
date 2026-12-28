"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { approvePuttyCourse } from "@/app/admin/actions";

/** Approves the drafts among a day's Putty holes together. */
export function ApproveCourse({ ids, next }: { ids: readonly string[]; next: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setBusy(true);
    setError(null);
    const res = await approvePuttyCourse(ids, note);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? "Failed.");
    router.push(next);
    router.refresh();
  }

  return (
    <div className="panel">
      <h2>Review</h2>
      <div style={{ display: "grid", gap: ".5rem", maxWidth: "26rem" }}>
        <textarea
          placeholder="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
        />
        {error && <p className="error">{error}</p>}
        <button type="button" disabled={busy} onClick={approve}>
          Approve {ids.length === 1 ? "this hole" : `all ${ids.length} holes`}
        </button>
      </div>
    </div>
  );
}
