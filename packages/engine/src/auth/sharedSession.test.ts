import { decode, encode } from "next-auth/jwt";
import { describe, expect, it } from "vitest";

import {
  SESSION_MAX_AGE_SECONDS,
  SHARED_SESSION_COOKIE,
  sharedSessionCookies,
} from "./sharedSession";

// ATLAS signs with NextAuth v4's own `encode` and a 90-day maxAge (src/lib/auth.ts). The games site
// reads with `decode` and the same secret: if this fails, the two logins no longer agree.
const SECRET = "test-secret-shared-by-both-sites";

describe("a session token made the way ATLAS makes it", () => {
  it("is read by the games site with the same secret", async () => {
    const token = await encode({
      token: { sub: "user_123", email: "student@example.com", role: "USER", name: "Student" },
      secret: SECRET,
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    const claims = await decode({ token, secret: SECRET });
    expect(claims?.sub).toBe("user_123");
    expect(claims?.email).toBe("student@example.com");
    expect(claims?.role).toBe("USER");
  });

  it("carries the staff roles", async () => {
    for (const role of ["PROFESSOR", "ADMIN"] as const) {
      const token = await encode({
        token: { sub: "u", email: "s@example.com", role },
        secret: SECRET,
      });
      expect((await decode({ token, secret: SECRET }))?.role).toBe(role);
    }
  });

  it("is refused with another secret (each environment has its own)", async () => {
    const token = await encode({
      token: { sub: "u", email: "s@example.com", role: "USER" },
      secret: SECRET,
    });
    await expect(decode({ token, secret: "another-environments-secret" })).rejects.toThrow();
  });

  it("is refused once expired (NextAuth allows 15 seconds of clock skew)", async () => {
    const token = await encode({
      token: { sub: "u", email: "s@example.com", role: "USER" },
      secret: SECRET,
      maxAge: -3600,
    });
    await expect(decode({ token, secret: SECRET })).rejects.toThrow();
  });
});

describe("the shared cookie", () => {
  it("has the name and attributes ATLAS sets in production", () => {
    expect(sharedSessionCookies(" .study-atlas.com ")).toEqual({
      sessionToken: {
        name: "__Secure-atlas.session-token",
        options: {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: true,
          domain: ".study-atlas.com",
        },
      },
    });
  });

  it("is left to NextAuth's host-only default when no domain is set (develop, staging, local)", () => {
    expect(sharedSessionCookies(undefined)).toBeUndefined();
    expect(sharedSessionCookies("")).toBeUndefined();
  });

  it("does not reuse NextAuth's default names", () => {
    expect(SHARED_SESSION_COOKIE).not.toBe("next-auth.session-token");
    expect(SHARED_SESSION_COOKIE).not.toBe("__Secure-next-auth.session-token");
  });

  it("matches the 90-day session length", () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(7_776_000);
  });
});
