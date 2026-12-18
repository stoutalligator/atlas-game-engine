import "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: "USER" | "PROFESSOR" | "ADMIN"; name?: string | null; email?: string | null };
  }
}
