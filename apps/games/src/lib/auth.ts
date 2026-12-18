import bcrypt from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { z } from "zod";

import { gamesDb } from "./db";
import { checkSignInLimit, clearSignInLimit } from "./rateLimit";
import { SESSION_MAX_AGE_SECONDS, type SharedRole, sharedSessionCookies } from "./sharedSession";

// Must stay equal to the study site's src/lib/auth.ts for what the cookie carries (docs/shared-auth.md):
// same secret, JWT strategy, 90-day maxAge, claims sub / email / role, bcrypt passwords.

const credentialsSchema = z.object({ email: z.string().email(), password: z.string().min(8) });

interface UserRow {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: SharedRole;
  passwordHash: string | null;
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const rows = await gamesDb.$queryRaw<UserRow[]>`
    SELECT "id", "name", "email", "image", "role"::text AS "role", "passwordHash"
    FROM public."User" WHERE "email" = ${email.trim().toLowerCase()} LIMIT 1`;
  return rows[0] ?? null;
}

async function roleOf(id: string): Promise<{ role: SharedRole; email: string | null } | null> {
  const rows = await gamesDb.$queryRaw<{ role: SharedRole; email: string | null }[]>`
    SELECT "role"::text AS "role", "email" FROM public."User" WHERE "id" = ${id} LIMIT 1`;
  return rows[0] ?? null;
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
  cookies: sharedSessionCookies(process.env.AUTH_COOKIE_DOMAIN),
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;
        const ip =
          (req.headers?.["x-forwarded-for"] as string | undefined)?.split(",")[0].trim() ??
          "unknown";
        const { email, password } = parsed.data;
        // Before the lookup, so the answer is the same whether or not the account exists.
        if (!(await checkSignInLimit(email, ip))) throw new Error("TooManyAttempts");
        let user: UserRow | null = null;
        try {
          user = await findUserByEmail(email);
        } catch (err) {
          console.error("[auth] lookup failed", err);
          return null;
        }
        if (!user?.passwordHash || !user.email) return null;
        if (!(await bcrypt.compare(password, user.passwordHash))) return null;
        await clearSignInLimit(email);
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: SharedRole }).role ?? "USER";
      } else if (token.sub) {
        // Re-read on every session read so a role change applies at once; a deleted account drops to USER.
        const row = await roleOf(token.sub);
        token.role = row?.role ?? "USER";
        if (row?.email) token.email = row.email;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        session.user.role = (token.role as SharedRole | undefined) ?? "USER";
      }
      return session;
    },
  },
};
