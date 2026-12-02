import { DEFAULT_DNA, type SlimeAccessory, type SlimeDNA, type SlimeFlavor } from "./types.ts";

/**
 * A short code for sharing a slime's look, like "SLIME-GC-7209": flavour letter, accessory letter,
 * opacity in percent, bubble count. Slime Lab also still reads the older JSON form.
 */
const FLAVOR_CODES: Record<SlimeFlavor, string> = { "classic-green": "G", "cyber-aqua": "A", "berry-pink": "P" };
const ACCESSORY_CODES: Record<SlimeAccessory, string> = {
  none: "N",
  sprout: "S",
  crown: "C",
  headphones: "H",
  shades: "D",
  wizard: "W",
};

export const OPACITY_RANGE = [0.45, 0.9] as const;
export const BUBBLE_RANGE = [3, 14] as const;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
const keyFor = <K extends string>(map: Record<K, string>, code: string) =>
  (Object.keys(map) as K[]).find((k) => map[k] === code);

export function encodeDna(dna: SlimeDNA): string {
  const opacity = Math.round(clamp(dna.translucency, OPACITY_RANGE) * 100);
  const bubbles = Math.round(clamp(dna.bubbleDensity, BUBBLE_RANGE));
  return `SLIME-${FLAVOR_CODES[dna.flavor] ?? "G"}${ACCESSORY_CODES[dna.accessory] ?? "N"}-${opacity}${String(bubbles).padStart(2, "0")}`;
}

/** The look in a share code or a Slime DNA JSON, or null when the text is neither. */
export function decodeDna(text: string): SlimeDNA | null {
  const raw = text.trim();
  const m = raw.toUpperCase().match(/^SLIME-([A-Z])([A-Z])-(\d{2})(\d{2})$/);
  if (m) {
    const flavor = keyFor(FLAVOR_CODES, m[1]);
    const accessory = keyFor(ACCESSORY_CODES, m[2]);
    if (!flavor || !accessory) return null;
    return {
      version: 1,
      flavor,
      accessory,
      translucency: clamp(Number(m[3]) / 100, OPACITY_RANGE),
      bubbleDensity: clamp(Number(m[4]), BUBBLE_RANGE),
    };
  }
  try {
    const json = JSON.parse(raw) as Partial<SlimeDNA>;
    if (!json || typeof json !== "object") return null;
    const flavor = json.flavor && json.flavor in FLAVOR_CODES ? json.flavor : null;
    const accessory = json.accessory && json.accessory in ACCESSORY_CODES ? json.accessory : null;
    if (!flavor && !accessory) return null;
    return {
      version: 1,
      flavor: flavor ?? DEFAULT_DNA.flavor,
      accessory: accessory ?? DEFAULT_DNA.accessory,
      translucency: clamp(Number(json.translucency ?? DEFAULT_DNA.translucency) || DEFAULT_DNA.translucency, OPACITY_RANGE),
      bubbleDensity: Math.round(clamp(Number(json.bubbleDensity ?? DEFAULT_DNA.bubbleDensity) || DEFAULT_DNA.bubbleDensity, BUBBLE_RANGE)),
    };
  } catch {
    return null;
  }
}
