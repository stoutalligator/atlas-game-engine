import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import type { ReactNode } from "react";

import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

// Editorial serif for headings and game names; a plain sans for everything else (the games inherit it).
const display = Fraunces({
  subsets: ["latin"],
  weight: ["600", "800"],
  variable: "--font-display",
});
const ui = Inter({ subsets: ["latin"], variable: "--font-ui" });

export const metadata: Metadata = {
  title: "ATLAS Games: a fresh set of games, every day",
  description:
    "Five quick daily puzzles: golf, doodles, outliers, risk and words. Play free, no sign-up needed.",
  icons: { icon: "/brand/helm-logo.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable}`}>
      <body className="g-body">
        <a href="#main" className="g-skip">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="g-main">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
