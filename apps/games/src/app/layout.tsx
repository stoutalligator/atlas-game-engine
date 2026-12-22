import type { Metadata } from "next";
import { Cabin, Inter, Source_Serif_4 } from "next/font/google";
import type { ReactNode } from "react";

import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

// A bookish serif for headings and game names, a warm sans for the site's own text. The games keep Inter
// (set on .g-stage), so they look the same here as on the study site.
const display = Source_Serif_4({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-display",
});
const ui = Cabin({ subsets: ["latin"], variable: "--font-ui" });
const game = Inter({ subsets: ["latin"], variable: "--font-game", preload: false });

export const metadata: Metadata = {
  title: "ATLAS Games: a fresh set of games, every day",
  description:
    "Five quick daily puzzles: golf, doodles, outliers, risk and words. Play free, no sign-up needed.",
  icons: { icon: "/brand/helm-logo.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable} ${game.variable}`}>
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
