import { createHmac } from "node:crypto";

import { gamesDb } from "./db";

// The same shared RateLimit table as the study site (public."RateLimit"), same limits and key shapes,
// so an attacker cannot get a fresh allowance by switching sites. Keys are HMAC'd: no email or IP is stored.
// The engine's client uses the "games" schema, so every table here is qualified with public.

const WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_MAX = 10;
const IP_MAX = 50;

const memory = new Map<string, { count: number; resetAt: number }>();

const hashKey = (key: string) =>
  createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "")
    .update(key)
    .digest("hex");

function inMemory(key: string, max: number): boolean {
  const now = Date.now();
  const hit = memory.get(key);
  if (!hit || hit.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  hit.count += 1;
  return hit.count <= max;
}

/** Counts one attempt for `key`; true while it is within `max` for the window. One atomic statement. */
export async function checkSharedRateLimit(key: string, max: number): Promise<boolean> {
  const hashed = hashKey(key);
  const now = new Date();
  const resetAt = new Date(now.getTime() + WINDOW_MS);
  try {
    const rows = await gamesDb.$queryRaw<{ count: number }[]>`
      INSERT INTO public."RateLimit" ("key", "count", "resetAt")
      VALUES (${hashed}, 1, (${resetAt}::timestamptz AT TIME ZONE 'UTC'))
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN public."RateLimit"."resetAt" <= (${now}::timestamptz AT TIME ZONE 'UTC') THEN 1 ELSE public."RateLimit"."count" + 1 END,
        "resetAt" = CASE WHEN public."RateLimit"."resetAt" <= (${now}::timestamptz AT TIME ZONE 'UTC') THEN EXCLUDED."resetAt" ELSE public."RateLimit"."resetAt" END
      RETURNING "count"
    `;
    return rows[0].count <= max;
  } catch (err) {
    console.error("[rateLimit] database check failed, using in-memory limit", err);
    return inMemory(hashed, max);
  }
}

export async function clearSharedRateLimit(key: string): Promise<void> {
  try {
    await gamesDb.$executeRaw`DELETE FROM public."RateLimit" WHERE "key" = ${hashKey(key)}`;
  } catch (err) {
    console.error("[rateLimit] clear failed", err);
  }
}

const accountKey = (email: string) => `login-account:${email.trim().toLowerCase()}`;

/** Counts a sign-in attempt against the account and the IP; true when both allow it. Same keys as the study site. */
export async function checkSignInLimit(email: string, ip: string): Promise<boolean> {
  const account = await checkSharedRateLimit(accountKey(email), ACCOUNT_MAX);
  const network = ip === "unknown" ? true : await checkSharedRateLimit(`login-ip:${ip}`, IP_MAX);
  return account && network;
}

export const clearSignInLimit = (email: string) => clearSharedRateLimit(accountKey(email));
