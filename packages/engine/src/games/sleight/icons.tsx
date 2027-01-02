// Sleight's own icons, on a 48×48 grid. Lines follow the text colour, so they
// read on both the velvet and the cream cards; `--ink-gold` fills the accents.
import type { ReactNode } from "react";

import type { Trick } from "./logic.js";

const GOLD = "var(--ink-gold, #f2c14e)";

/** A four-pointed glint centred on (x, y). */
const glint = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

function Svg({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      className={className ? `ag-sl-svg ${className}` : "ag-sl-svg"}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const ICONS: Record<Trick, ReactNode> = {
  // A tile breaking up and drifting away.
  vanish: (
    <>
      <path d="M25 11H11a4 4 0 0 0-4 4v18a4 4 0 0 0 4 4h14" />
      <path d="M25 11v26" strokeDasharray="1 6" />
      <g fill={GOLD} stroke="none">
        <rect x="29" y="13" width="6" height="6" rx="1.5" transform="rotate(14 32 16)" />
        <rect x="31" y="26" width="5" height="5" rx="1.2" transform="rotate(-18 33.5 28.5)" />
        <rect x="39" y="19" width="4" height="4" rx="1" transform="rotate(28 41 21)" />
        <circle cx="41" cy="33" r="1.8" />
        <circle cx="39" cy="9" r="1.4" />
      </g>
    </>
  ),
  // A wand and what comes off the end of it.
  conjure: (
    <>
      <path d="M8 40 29 19" strokeWidth="4.5" />
      <path d="m25 23 4-4" stroke={GOLD} strokeWidth="4.5" />
      <g fill={GOLD} stroke="none">
        <path d={glint(35, 12, 8)} />
        <path d={glint(15, 13, 5)} />
        <path d={glint(38, 30, 4.5)} />
      </g>
    </>
  ),
  // One tile turning into another.
  switch: (
    <>
      <rect x="16" y="16" width="16" height="16" rx="3" fill={GOLD} stroke="none" />
      <path d="M9 21C11 12 18 7 26 8c5 .6 9 3 12 7" />
      <path d="m39 7-.6 9-8.6-1" />
      <path d="M39 27c-2 9-9 14-17 13-5-.6-9-3-12-7" />
      <path d="m9 41 .6-9 8.6 1" />
    </>
  ),
  // A hand mirror catching the light.
  mirror: (
    <>
      <ellipse cx="24" cy="18" rx="12.5" ry="14" />
      <ellipse cx="24" cy="18" rx="7.5" ry="9" fill={GOLD} stroke="none" />
      <path d="M20.5 17c.5-3 2-4.8 4-5.6" stroke="#fffaf0" />
      <path d="M24 32v4" />
      <path d="M21.5 36h5l-1 7a1.6 1.6 0 0 1-3 0Z" fill="currentColor" />
    </>
  ),
  // A fan of three cards.
  shuffle: (
    <>
      <rect x="8" y="12" width="15" height="23" rx="2.5" transform="rotate(-20 15.5 23.5)" />
      <rect x="25" y="12" width="15" height="23" rx="2.5" transform="rotate(20 32.5 23.5)" />
      <rect x="16.5" y="9" width="15" height="24" rx="2.5" fill={GOLD} />
      <path d="M24 16.5 27.5 21 24 25.5 20.5 21Z" fill="currentColor" stroke="none" />
      <path d="M12 42c7-3 17-3 24 0" />
    </>
  ),
  // A bell ringing out.
  echo: (
    <>
      <path d="M10 33c4-3 3-9 4-14 1-5 5-8 10-8s9 3 10 8c1 5 0 11 4 14Z" fill={GOLD} />
      <path d="M24 11V7" />
      <circle cx="24" cy="38" r="3.5" fill="currentColor" stroke="none" />
      <path d="M6 12c-2 3-3 6-3 10M42 12c2 3 3 6 3 10" />
    </>
  ),
  // Two matching tiles changing together.
  twins: (
    <>
      <rect x="6" y="20" width="15" height="19" rx="3" fill={GOLD} />
      <rect x="27" y="20" width="15" height="19" rx="3" fill={GOLD} />
      <path d="M13.5 14c3-7 18-7 21 0" />
      <path d="m11 9 2 6 6-2M37 9l-2 6-6-2" />
    </>
  ),
  // Two blocks coming together.
  double: (
    <>
      <rect x="4" y="17" width="14" height="14" rx="3" />
      <rect x="30" y="17" width="14" height="14" rx="3" fill={GOLD} />
      <path d="M28 24h-8" />
      <path d="m24 19-5 5 5 5" />
      <path d="M12 39h24" />
    </>
  ),
  // A block making for the door.
  escape: (
    <>
      <path d="M22 8H8v32h14" />
      <rect x="29" y="17" width="14" height="14" rx="3" fill={GOLD} />
      <path d="M15 24h10" />
      <path d="m21 19 5 5-5 5" />
    </>
  ),
  // A rabbit coming up out of a top hat.
  rabbit: (
    <>
      <g fill="#fffaf0" stroke="#2a0f1f" strokeWidth="1.8">
        <path d="M20 19c-4-5-6-15-2.5-16S23 11 23.5 18Z" />
        <path d="M27 18c1-7 5-14 8.5-12S33 16 31 20Z" />
        <path d="M15 28c0-8 4-12 10-12s9 4 9 12Z" />
      </g>
      <g fill="#2a0f1f" stroke="none">
        <circle cx="21.5" cy="22" r="1.5" />
        <circle cx="28.5" cy="22" r="1.5" />
      </g>
      <path d="M12 28h24l-3 15H15Z" fill="#2a0f1f" stroke="currentColor" />
      <path d="M14 34h20" stroke={GOLD} strokeWidth="4" />
      <path d="M6 28h36" strokeWidth="4" />
    </>
  ),
};

export const TrickIcon = ({ trick, className }: { trick: Trick; className?: string }) => (
  <Svg className={className}>{ICONS[trick]}</Svg>
);

export const PeekIcon = () => (
  <Svg>
    <path d="M4 24c5-8.500 12-13 20-13s15 4.500 20 13c-5 8.500-12 13-20 13S9 32.500 4 24Z" />
    <circle cx="24" cy="24" r="7" fill={GOLD} stroke="none" />
    <circle cx="24" cy="24" r="2.600" fill="currentColor" stroke="none" />
  </Svg>
);

/** A rose thrown onto the stage: the score. */
export const RoseIcon = () => (
  <Svg>
    <path d="M24 25v19" />
    <path
      d="M24 37c-2-6-7-8-12-7 1 5 5 8 12 7ZM24 33c2-5 6-7 11-6-1 5-5 7-11 6Z"
      fill="currentColor"
    />
    <path
      d="M13 11c0 9 4 15 11 15s11-6 11-15c-3 0-5 1-6 3-1-4-3-7-5-9-2 2-4 5-5 9-1-2-3-3-6-3Z"
      fill={GOLD}
      stroke="none"
    />
    <path d="M19 15c1 5 3 7 5 7s5-2 5-7" stroke="#2a0f1f" strokeWidth="1.8" />
  </Svg>
);
