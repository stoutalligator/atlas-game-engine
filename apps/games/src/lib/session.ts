import { getServerSession } from "next-auth";

import { authOptions } from "./auth";

/** The signed-in player's id, or null for a guest. */
export async function signedInUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return session?.user?.id || null;
}
