import type { ReactNode } from "react";

/** Re-mounts on every navigation, so each page eases in (no motion with prefers-reduced-motion). */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="g-page">{children}</div>;
}
