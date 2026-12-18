import Link from "next/link";

import { LoginForm } from "./LoginForm";

export default async function LoginPage({
  searchParams,
}: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only same-site paths, so a link cannot send someone elsewhere after signing in.
  const target = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
  return (
    <>
      <h1>Sign in</h1>
      <p className="lede">
        Use your ATLAS account: the same email and password work on the study site.
      </p>
      <LoginForm next={target} />
      <p className="muted">
        New here? <Link href="/signup">Make a free account</Link>.
      </p>
    </>
  );
}
