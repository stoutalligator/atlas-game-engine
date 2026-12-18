import { avatarHex, initials } from "@/lib/avatar";

/** A round initials avatar in the player's colour. Decorative: the name is always shown beside it. */
export function Avatar({
  name,
  color,
  seed,
  size = "md",
}: {
  name: string;
  color: string | null | undefined;
  seed: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`g-avatar g-avatar-${size}`}
      style={{ "--avatar": avatarHex(color, seed) } as React.CSSProperties}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
