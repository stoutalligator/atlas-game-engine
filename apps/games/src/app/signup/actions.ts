"use server";

import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { z } from "zod";

import { findUserByEmail } from "@/lib/auth";
import { gamesDb } from "@/lib/db";
import { checkSharedRateLimit } from "@/lib/rateLimit";

const schema = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  terms: z.literal(true),
});

/** cuid-shaped id (the study site's ids are cuids made in code; the column has no default). */
const newId = () => `c${Date.now().toString(36)}${randomBytes(9).toString("hex")}`;

/**
 * Creates a normal ATLAS account (role USER) in the shared User table, so it also signs in on the study
 * site. No email is sent (the study site's confirm-email reminder applies to it later). Rate limited per IP.
 */
export async function signUp(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check your details and accept the terms." };
  const { name, email, password } = parsed.data;

  const ip = ((await headers()).get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (ip !== "unknown" && !(await checkSharedRateLimit(`signup-ip:${ip}`, 10))) {
    return { ok: false, error: "Too many sign-ups from here. Try again later." };
  }
  if (await findUserByEmail(email))
    return { ok: false, error: "That email already has an account. Sign in instead." };

  const hash = await bcrypt.hash(password, 12);
  try {
    await gamesDb.$executeRaw`
      INSERT INTO public."User" ("id", "name", "email", "passwordHash", "role", "updatedAt", "termsAcceptedAt", "signupSource")
      VALUES (${newId()}, ${name}, ${email.toLowerCase()}, ${hash}, 'USER', NOW(), NOW(), 'games')`;
  } catch {
    // A simultaneous sign-up with the same email hits the unique index.
    return { ok: false, error: "That email already has an account. Sign in instead." };
  }
  return { ok: true };
}
