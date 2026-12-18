/** "2026-12-17" → "Thu, Dec 17". The key is a calendar day, so it is read at noon UTC to stay on that day. */
export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
