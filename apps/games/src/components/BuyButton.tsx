"use client";

import { useState } from "react";

import { startGamesPassCheckout } from "@/app/premium/actions";

export function BuyButton({ label }: { label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="buy"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          // A successful start redirects to Stripe and never returns.
          const res = await startGamesPassCheckout();
          setBusy(false);
          setError(res.error);
        }}
      >
        {busy ? "Opening checkout..." : label}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
