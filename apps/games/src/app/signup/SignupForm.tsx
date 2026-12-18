"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

import { signUp } from "./actions";

export function SignupForm() {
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
        const res = await signUp({
          name: String(f.get("name")),
          email: String(f.get("email")),
          password: String(f.get("password")),
          terms: f.get("terms") === "on",
        });
        if (!res.ok) {
          setBusy(false);
          setError(res.error);
          return;
        }
        const login = await signIn("credentials", {
          email: String(f.get("email")),
          password: String(f.get("password")),
          redirect: false,
        });
        window.location.assign(login?.ok ? "/" : "/login");
      }}
    >
      <label>
        Display name (shown on leaderboards)
        <input name="name" type="text" required maxLength={60} autoComplete="nickname" />
      </label>
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password (8+ characters)
        <input name="password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label style={{ display: "flex", gap: ".5rem", fontWeight: 400 }}>
        <input name="terms" type="checkbox" required />
        <span>
          I agree to the <a href="https://study-atlas.com/terms">Terms of Use</a> and{" "}
          <a href="https://study-atlas.com/privacy">Privacy Policy</a>.
        </span>
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? "Creating..." : "Create account"}
      </button>
    </form>
  );
}
