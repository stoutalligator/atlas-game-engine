// An item's picture for the bag and the scorecard, drawn with the same
// sprites as the course so they match on every phone.

import { useEffect, useRef } from "react";
import type { ItemId } from "./items.js";
import { drawItemIcon } from "./sprites.js";

export function ItemIcon({ item, size = 28 }: { item: ItemId; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(size * dpr);
    cv.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    drawItemIcon(ctx, item, size);
  }, [item, size]);
  return (
    <span className="pt-icon" aria-hidden="true">
      <canvas ref={ref} style={{ width: size, height: size, display: "block" }} />
    </span>
  );
}
