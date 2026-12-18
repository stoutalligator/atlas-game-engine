"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="auth"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const f = new FormData(e.currentTarget);
        const res = await signIn("credentials", {
          email: String(f.get("email")),
          password: String(f.get("password")),
          redirect: false,
        });
        if (res?.ok) {
          window.location.assign(next);
          return;
        }
        setBusy(false);
        setError(
          res?.error === "TooManyAttempts"
            ? "Too many attempts. Try again in a few minutes."
            : "That email and password don't match.",
        );
      }}
    >
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="current-password"
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
