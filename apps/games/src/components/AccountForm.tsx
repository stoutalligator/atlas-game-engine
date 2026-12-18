"use client";

import { useState } from "react";

import { saveAccountSettings } from "@/app/account/actions";
import { AVATAR_COLORS, AVATAR_COLOR_NAMES, avatarHex, initials } from "@/lib/avatar";
import { CheckIcon } from "./Icons";

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; text: string };

/** Display name, avatar colour and leaderboard visibility. */
export function AccountForm({
  name,
  showOnBoards,
  color,
  seed,
}: {
  name: string;
  showOnBoards: boolean;
  color: string | null;
  seed: string;
}) {
  const [draftName, setDraftName] = useState(name);
  const [draftColor, setDraftColor] = useState<string>(
    color && color in AVATAR_COLORS ? color : "",
  );
  const [show, setShow] = useState(showOnBoards);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const dirty = draftName !== name || draftColor !== (color ?? "") || show !== showOnBoards;

  return (
    <form
      className="g-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus({ kind: "saving" });
        const res = await saveAccountSettings({
          name: draftName,
          showOnBoards: show,
          avatarColor: draftColor || null,
        }).catch(() => ({ ok: false, error: "Could not save. Try again." }));
        setStatus(
          res.ok ? { kind: "saved" } : { kind: "error", text: res.error ?? "Could not save." },
        );
      }}
    >
      <div className="g-field">
        <label htmlFor="display-name">Display name</label>
        <input
          id="display-name"
          name="name"
          type="text"
          required
          maxLength={60}
          autoComplete="nickname"
          value={draftName}
          onChange={(e) => {
            setDraftName(e.target.value);
            setStatus({ kind: "idle" });
          }}
        />
        <p className="g-field-hint">Shown on leaderboards and on the ATLAS study site.</p>
      </div>

      <fieldset className="g-field">
        <legend>Avatar colour</legend>
        <div className="g-swatches">
          {AVATAR_COLOR_NAMES.map((c) => (
            <label
              key={c}
              className="g-swatch"
              style={{ "--swatch": AVATAR_COLORS[c] } as React.CSSProperties}
            >
              <input
                type="radio"
                name="avatarColor"
                value={c}
                checked={draftColor === c}
                onChange={() => {
                  setDraftColor(c);
                  setStatus({ kind: "idle" });
                }}
              />
              <span className="g-swatch-dot" aria-hidden="true">
                {draftColor === c ? <CheckIcon /> : initials(draftName || "?")}
              </span>
              <span className="g-sr">{c}</span>
            </label>
          ))}
        </div>
        {!draftColor && (
          <p className="g-field-hint">
            None chosen: you get{" "}
            <span
              className="g-swatch-inline"
              style={{ background: avatarHex(null, seed) }}
              aria-hidden="true"
            />{" "}
            automatically.
          </p>
        )}
      </fieldset>

      <div className="g-field g-field-row">
        <div>
          <span className="g-field-label" id="boards-label">
            Show me on leaderboards
          </span>
          <p className="g-field-hint" id="boards-hint">
            Off: you still see your own rank, but others don&apos;t see you.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={show}
          aria-labelledby="boards-label"
          aria-describedby="boards-hint"
          className="g-switch"
          onClick={() => {
            setShow((s) => !s);
            setStatus({ kind: "idle" });
          }}
        >
          <span className="g-switch-thumb" />
        </button>
      </div>

      <div className="g-form-actions">
        <button
          type="submit"
          className="g-btn g-btn-primary"
          disabled={!dirty || status.kind === "saving"}
        >
          {status.kind === "saving" ? "Saving…" : "Save changes"}
        </button>
        <output className="g-form-status" aria-live="polite">
          {status.kind === "saved" && (
            <span className="g-saved">
              <CheckIcon /> Saved
            </span>
          )}
          {status.kind === "error" && <span className="error">{status.text}</span>}
        </output>
      </div>
    </form>
  );
}
