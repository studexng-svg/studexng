// src/lib/adminShieldPosition.ts
// Where the draggable admin shield sits. Stored as a CORNER, not pixels: a
// pixel position saved in a full-screen window (e.g. x=1850) is off-screen as
// soon as the window shrinks, which is exactly how the shield used to vanish.
// A corner rendered with CSS right/bottom stays in view at every window size.

export type Corner = { h: "left" | "right"; v: "top" | "bottom" };

export const DEFAULT_CORNER: Corner = { h: "right", v: "bottom" };

/** Nearest corner to an element whose top-left is (x, y), by its centre point. */
export function cornerFromPoint(x: number, y: number, w: number, h: number, vw: number, vh: number): Corner {
  return {
    h: x + w / 2 < vw / 2 ? "left" : "right",
    v: y + h / 2 < vh / 2 ? "top" : "bottom",
  };
}

/**
 * Reads the saved value. Accepts the current {h, v} format and the old
 * {x, y} pixel format (converted against the viewport it was most likely
 * saved in: anything past the middle counts as right/bottom, and a value
 * larger than today's viewport is by definition right/bottom). Anything
 * unreadable falls back to the default corner.
 */
export function parseSavedCorner(raw: string | null, vw: number, vh: number): Corner {
  if (!raw) return DEFAULT_CORNER;
  try {
    const v = JSON.parse(raw);
    if ((v?.h === "left" || v?.h === "right") && (v?.v === "top" || v?.v === "bottom")) {
      return { h: v.h, v: v.v };
    }
    if (typeof v?.x === "number" && typeof v?.y === "number") {
      return cornerFromPoint(v.x, v.y, 44, 44, vw, vh);
    }
  } catch { /* fall through */ }
  return DEFAULT_CORNER;
}
