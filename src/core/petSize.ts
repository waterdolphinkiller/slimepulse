/**
 * Pet size. The slime is always drawn on a 280×280 stage; the "Slime Size" setting scales that
 * stage and resizes the transparent pet window to match, so a smaller slime also takes up less
 * of the screen. The speech bubble and the menu are not scaled, so their text stays readable.
 */

export const PET_STAGE_PX = 280;

/** The sizes offered in Settings, smallest first. */
export const PET_SIZES = [0.6, 0.75, 0.9, 1, 1.25] as const;

/** Default size. Before version 2 it was 1 (100%), which was too big on laptop screens. */
export const DEFAULT_PET_SCALE = 0.75;

/** Bumped when the default size changed, so saved configs holding the old default can follow it. */
export const PET_SCALE_VERSION = 2;

const MIN_SCALE = PET_SIZES[0];
const MAX_SCALE = PET_SIZES[PET_SIZES.length - 1];

export function clampPetScale(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_PET_SCALE;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, n));
}

/**
 * The size to use for a saved config. Configs saved before version 2 stored the old default (1)
 * even when nobody picked it, so 1 moves to the new default; a size someone picked (0.75, 1.25)
 * is kept.
 */
export function migratePetScale(saved: { petScale?: unknown; petScaleVersion?: unknown }): number {
  if (saved.petScaleVersion === PET_SCALE_VERSION) return clampPetScale(saved.petScale);
  if (saved.petScale === undefined || Number(saved.petScale) === 1) return DEFAULT_PET_SCALE;
  return clampPetScale(saved.petScale);
}

/** Side of the square pet window, in logical pixels, for a size. */
export function petWindowSize(scale: number): number {
  return Math.round(PET_STAGE_PX * clampPetScale(scale));
}

/**
 * Top-left corner for the resized window that keeps the slime where it was: it sits at the
 * bottom centre of the window, so the bottom edge and the horizontal centre stay put.
 */
export function anchoredPosition(
  pos: { x: number; y: number },
  oldSize: { width: number; height: number },
  newSize: { width: number; height: number }
): { x: number; y: number } {
  return {
    x: Math.round(pos.x + (oldSize.width - newSize.width) / 2),
    y: Math.round(pos.y + (oldSize.height - newSize.height)),
  };
}
