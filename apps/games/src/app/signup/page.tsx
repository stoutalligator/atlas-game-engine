import Link from "next/link";

import { SignupForm } from "./SignupForm";

export default function SignupPage() {
  return (
    <>
      <h1>Make a free account</h1>
      <p className="lede">
        Put your name on the leaderboards, keep your progress on every device, and join tournaments
        and events when they arrive. One account works on ATLAS Games and the ATLAS study site.
      </p>
      <SignupForm />
      <p className="muted">
        Already have one? <Link href="/login">Sign in</Link>.
      </p>
    </>
  );
}
