/**
 * Layout for the right-click bubble ring. The bubbles sit on an arc over the slime (or under it
 * when the slime is too close to the top of the screen). The pet window is small, so while the
 * menu is open it grows around the slime and the slime layer shifts inside it to stay put on
 * screen. All values are logical (CSS) pixels; screen positions are in the same units.
 */

/** Diameter of one bubble. */
export const BUBBLE_PX = 46;
/** Space kept between the outer bubbles and the edge of the window. */
export const MENU_PAD = 8;
/** Angle kept free at each end of the arc, so the outer bubbles do not sit level with the slime. */
export const ARC_EDGE = (12 * Math.PI) / 180;
const MIN_RADIUS = 110;
const GAP = 8;
/** The slime's centre on its 280×280 stage. */
export const SLIME_ANCHOR = { x: 140, y: 196 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MenuPlan {
  /** Window position and size while the menu is open. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** How far the slime layer moves inside the bigger window, so it stays where it was on screen. */
  shiftX: number;
  shiftY: number;
  /** Centre of the arc inside the window, its radius and the angle between neighbouring bubbles. */
  centerX: number;
  centerY: number;
  radius: number;
  step: number;
  /** True when the arc hangs under the slime instead of over it. */
  below: boolean;
}

/** Angle between neighbours when `count` bubbles share the arc. */
export function arcStep(count: number): number {
  const span = Math.PI - 2 * ARC_EDGE;
  return count > 1 ? span / (count - 1) : span;
}

/** Smallest radius at which `count` bubbles fit on the arc without touching. */
export function arcRadius(count: number, bubble = BUBBLE_PX): number {
  const chord = bubble + GAP;
  return Math.max(MIN_RADIUS, Math.ceil(chord / (2 * Math.sin(arcStep(count) / 2))));
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

/**
 * Where the menu goes. `side` and `scale` describe the pet window now (the slime is drawn at
 * `scale` on its 280 px stage, top-left of the window); `win` is the window's top-left on screen
 * and `work` the usable screen area (without the taskbar).
 */
export function planMenu(opts: { side: number; scale: number; win: { x: number; y: number }; work: Rect; count: number }): MenuPlan {
  const { side, scale, win, work, count } = opts;
  const radius = arcRadius(count);
  const reach = radius + BUBBLE_PX / 2 + MENU_PAD; // arc centre → outer edge of a bubble, plus margin
  const sx = SLIME_ANCHOR.x * scale;
  const sy = SLIME_ANCHOR.y * scale;

  const width = Math.max(side, Math.ceil(2 * reach));
  const upNeed = Math.max(0, Math.ceil(reach - sy));
  const downNeed = Math.max(0, Math.ceil(sy + reach - side));

  let below = false;
  let top = win.y - upNeed;
  let height = side + upNeed;
  if (top < work.y) {
    if (win.y + side + downNeed <= work.y + work.height) {
      below = true;
      top = win.y;
      height = side + downNeed;
    } else {
      // Neither fits: grow up as far as the screen allows; the arc then overlaps the slime a little.
      top = Math.min(win.y, work.y);
      height = side + (win.y - top);
    }
  }

  const left = clamp(win.x - (width - side) / 2, work.x, work.x + work.width - width);
  const shiftX = Math.round(win.x - left);
  const shiftY = Math.round(win.y - top);
  const centerX = clamp(shiftX + sx, reach, width - reach);
  const centerY = below ? clamp(shiftY + sy, 0, height - reach) : clamp(shiftY + sy, reach, height);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width,
    height,
    shiftX,
    shiftY,
    centerX: Math.round(centerX),
    centerY: Math.round(centerY),
    radius,
    step: arcStep(count),
    below,
  };
}

/**
 * Bubble centres, left to right. Fewer bubbles than the plan was made for (a sub-menu) keep the
 * same spacing and gather around the top (or bottom) of the arc.
 */
export function bubblePositions(plan: MenuPlan, count: number): Array<{ x: number; y: number }> {
  const mid = plan.below ? Math.PI / 2 : (3 * Math.PI) / 2;
  const dir = plan.below ? -1 : 1; // below the slime the angle runs the other way, so it still reads left to right
  return Array.from({ length: count }, (_, i) => {
    const a = mid + dir * (i - (count - 1) / 2) * plan.step;
    return { x: Math.round(plan.centerX + plan.radius * Math.cos(a)), y: Math.round(plan.centerY + plan.radius * Math.sin(a)) };
  });
}

/** Where the caption (name and hint of the bubble under the cursor) goes: inside the arc. */
export function captionPosition(plan: MenuPlan): { x: number; y: number } {
  const off = plan.radius * 0.58;
  return { x: plan.centerX, y: Math.round(plan.below ? plan.centerY + off : plan.centerY - off) };
}
