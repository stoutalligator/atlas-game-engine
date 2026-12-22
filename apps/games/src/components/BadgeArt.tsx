import type { BadgeIcon, BadgeLook, BadgeTone } from "@/lib/badges";

const NAVY = "#101f3a";
const CREAM = "#fff6e7";

/** Medal colour and the colour drawn on it. */
const TONES: Record<BadgeTone, readonly [string, string]> = {
  gold: ["#f0bd55", NAVY],
  silver: ["#cfd6de", NAVY],
  bronze: ["#dca06f", NAVY],
  sage: ["#8ead8b", NAVY],
  coral: ["#bf402b", CREAM],
  blue: ["#235a8f", CREAM],
  navy: ["#173052", "#f0bd55"],
};
const LOCKED = ["#efe3cc", "#a8977a"] as const;

const ICONS: Record<BadgeIcon, React.ReactNode> = {
  drive: (
    <>
      <path d="M38 70V30l26 9-26 9" fill="none" />
      <path d="M28 70h24" />
      <circle cx="66" cy="66" r="5" />
    </>
  ),
  flag: <path d="M36 74V27h30l-7 11 7 11H36" fill="none" />,
  flame: (
    <path
      d="M52 26c4 14 16 16 16 31a18 18 0 0 1-36 0c0-9 6-12 8-20 6 4 7 9 7 9s9-6 5-20z"
      fill="none"
    />
  ),
  star: <path d="M50 27l7 15 16 2-12 11 3 17-14-9-14 9 3-17-12-11 16-2z" fill="none" />,
  check: <path d="M33 51l12 12 23-25" fill="none" />,
  trophy: (
    <path
      d="M38 30h24v13a12 12 0 0 1-24 0zM38 35h-8c0 9 4 12 9 12M62 35h8c0 9-4 12-9 12M50 55v12M40 69h20"
      fill="none"
    />
  ),
  crown: <path d="M31 65V35l11 13 8-18 8 18 11-13v30z" fill="none" />,
  pencil: <path d="M35 65l4-14 22-22 10 10-22 22zM55 35l10 10" fill="none" />,
  planet: (
    <>
      <circle cx="50" cy="50" r="13" fill="none" />
      <ellipse cx="50" cy="50" rx="26" ry="8" fill="none" transform="rotate(-22 50 50)" />
    </>
  ),
  grid: <path d="M32 32h36v36H32zM44 32v36M56 32v36M32 44h36M32 56h36" fill="none" />,
  letters: <path d="M30 34l9 32 11-24 11 24 9-32" fill="none" />,
  calendar: <path d="M32 34h36v32H32zM32 44h36M41 28v10M59 28v10" fill="none" />,
  compass: (
    <>
      <circle cx="50" cy="50" r="23" fill="none" />
      <path d="M61 39 54 54 39 61 46 46z" fill="none" />
    </>
  ),
};

/** The scalloped edge: 36 points, alternately out and in. */
const EDGE = Array.from({ length: 36 }, (_, i) => {
  const r = i % 2 === 0 ? 47 : 43;
  const a = (i * Math.PI) / 18;
  return `${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`;
}).join(" ");

/** A medal, faded until earned. Decorative: say its name and state in text beside it. */
export function BadgeArt({
  icon,
  tone,
  ribbon,
  pips = 0,
  earned = true,
}: BadgeLook & { earned?: boolean }) {
  const [fill, ink] = earned ? TONES[tone] : LOCKED;
  return (
    <svg className="g-medal" viewBox="0 0 100 100" aria-hidden="true">
      <g stroke={ink} strokeLinecap="round" strokeLinejoin="round">
        <polygon points={EDGE} fill={fill} strokeWidth="3" />
        <circle cx="50" cy="50" r="34" fill="none" strokeWidth="2" strokeDasharray="2 4" />
        <g strokeWidth="4" fill={ink}>
          {ICONS[icon]}
        </g>
      </g>
      {pips > 0 && (
        // On their own plate, clear of the medal's inner ring, so three and four dots stay easy to count.
        <>
          <rect x={43 - pips * 6} y="75" width={14 + pips * 12} height="18" rx="9" fill={NAVY} />
          {Array.from({ length: pips }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical dots
            <circle key={i} cx={50 - (pips - 1) * 6 + i * 12} cy="84" r="4" fill={CREAM} />
          ))}
        </>
      )}
      {ribbon && (
        <>
          <rect x="20" y="76" width="60" height="17" rx="4" fill={NAVY} />
          <text x="50" y="88" fontSize="11" fontWeight="700" textAnchor="middle" fill="#fff">
            {ribbon}
          </text>
        </>
      )}
    </svg>
  );
}
