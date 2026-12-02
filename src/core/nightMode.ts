/** The night-glow bubble cycles auto → on → off → auto. "auto" follows the Slime Lab setting. */
export type NightMode = "auto" | "on" | "off";

export function nextNightMode(mode: NightMode): NightMode {
  return mode === "auto" ? "on" : mode === "on" ? "off" : "auto";
}

export function nightGlowOn(mode: NightMode, autoEnabled: boolean, lateNight: boolean): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  return autoEnabled && lateNight;
}
