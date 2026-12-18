import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "./auth";

/** The admin's name for the review trail; redirects anyone who is not an ADMIN. Role is re-read from the DB on every session read. */
export async function requireAdmin(): Promise<{ id: string; name: string }> {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?next=/admin");
  if (session.user.role !== "ADMIN") redirect("/");
  return { id: session.user.id, name: session.user.name || session.user.email || session.user.id };
}

/** The review games and how their rows are reached. */
export const REVIEW_GAMES = ["putty", "box-plot", "doodle"] as const;
export type ReviewGame = (typeof REVIEW_GAMES)[number];
export const isReviewGame = (g: string): g is ReviewGame =>
  (REVIEW_GAMES as readonly string[]).includes(g);

export const REVIEW_TITLES: Record<ReviewGame, string> = {
  putty: "Putty holes",
  "box-plot": "Box Plot boards",
  doodle: "Doodle variants",
};
