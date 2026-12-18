"use client";

import { useState } from "react";

import { saveAccountSettings } from "@/app/account/actions";

export function AccountForm({ name, showOnBoards }: { name: string; showOnBoards: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="auth"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const f = new FormData(e.currentTarget);
        const res = await saveAccountSettings({
          name: String(f.get("name")),
          showOnBoards: f.get("show") === "on",
        });
        setBusy(false);
        setMessage(res.ok ? "Saved." : (res.error ?? "Could not save."));
      }}
    >
      <label>
        Display name
        <input name="name" type="text" required maxLength={60} defaultValue={name} />
      </label>
      <label style={{ display: "flex", gap: ".5rem", fontWeight: 400 }}>
        <input name="show" type="checkbox" defaultChecked={showOnBoards} />
        <span>
          Show my name on the global leaderboards. Turn off to see your own rank without others
          seeing you.
        </span>
      </label>
      {message && <p className="muted">{message}</p>}
      <button type="submit" disabled={busy}>
        {busy ? "Saving..." : "Save"}
      </button>
    </form>
  );
}
