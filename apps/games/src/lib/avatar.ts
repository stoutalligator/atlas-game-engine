// Avatar colours are shared with the ATLAS study site (public."User"."avatarColor" holds the name).
export const AVATAR_COLORS = {
  cyan: "#0e9fb8",
  indigo: "#4f5bd5",
  emerald: "#16956b",
  amber: "#d48a0b",
  rose: "#d94a6a",
  slate: "#4b5b70",
} as const;
export type AvatarColor = keyof typeof AVATAR_COLORS;
export const AVATAR_COLOR_NAMES = Object.keys(AVATAR_COLORS) as AvatarColor[];

export const isAvatarColor = (v: unknown): v is AvatarColor =>
  typeof v === "string" && v in AVATAR_COLORS;

/** A colour for anyone: their chosen one, else one picked steadily from their id. */
export function avatarHex(color: string | null | undefined, seed: string): string {
  if (isAvatarColor(color)) return AVATAR_COLORS[color];
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Object.values(AVATAR_COLORS)[h % AVATAR_COLOR_NAMES.length];
}

/** Up to two initials from a display name. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = [...parts[0]][0] ?? "";
  const last = parts.length > 1 ? ([...parts[parts.length - 1]][0] ?? "") : "";
  return (first + last).toUpperCase();
}
