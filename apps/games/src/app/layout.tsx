import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "ATLAS Games: a new set of daily puzzles every day",
  description: "Five quick daily puzzles. Play free in your browser, no sign-up needed.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        <main>{children}</main>
        <footer className="site-footer">
          <a href="https://study-atlas.com/terms">Terms</a> |{" "}
          <a href="https://study-atlas.com/privacy">Privacy</a> |{" "}
          <a href="https://study-atlas.com">ATLAS study site</a>
        </footer>
      </body>
    </html>
  );
}
