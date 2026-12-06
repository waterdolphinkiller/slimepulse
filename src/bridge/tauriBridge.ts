import type {
  AgentEventPayload,
  CostCapEvent,
  HardwareMetrics,
  LocalCursorPos,
  PawTapEvent,
} from "../core/types.ts";
import { anchoredPosition } from "../core/petSize.ts";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function invokeSafe<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isTauriEnv()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriEnv()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().startDragging();
}

/**
 * Resize the square pet window to `logicalSize` px. With `keepFeet` the window grows or shrinks
 * around the slime's feet (bottom centre) instead of its top-left corner. Returns true when the
 * window moved, so the caller can save the new position.
 */
export async function resizePetWindow(logicalSize: number, keepFeet: boolean): Promise<boolean> {
  if (!isTauriEnv()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const { PhysicalPosition, PhysicalSize } = await import("@tauri-apps/api/dpi");
    const win = getCurrentWindow();
    const factor = await win.scaleFactor();
    const side = Math.round(logicalSize * factor);
    const oldSize = await win.outerSize();
    if (oldSize.width === side && oldSize.height === side) return false;
    const pos = keepFeet ? await win.outerPosition() : null;
    await win.setSize(new PhysicalSize(side, side));
    if (!pos) return false;
    const next = anchoredPosition(pos, oldSize, { width: side, height: side });
    await win.setPosition(new PhysicalPosition(next.x, next.y));
    return true;
  } catch (err) {
    console.warn("SlimePulse: could not resize the pet window", err);
    return false;
  }
}

export interface PetWindowGeometry {
  /** Window top-left on screen and its size, in logical px. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Usable area of the window's monitor (without the taskbar), logical px. */
  work: { x: number; y: number; width: number; height: number };
}

/** Where the pet window is and how much screen it has around it. In a browser: the page itself. */
export async function getPetWindowGeometry(): Promise<PetWindowGeometry> {
  const browser = (): PetWindowGeometry => ({
    x: 0,
    y: 0,
    width: window.innerWidth,
    height: window.innerHeight,
    work: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
  });
  if (!isTauriEnv()) return browser();
  try {
    const { getCurrentWindow, currentMonitor } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const f = await win.scaleFactor();
    const pos = await win.outerPosition();
    const size = await win.outerSize();
    const mon = await currentMonitor();
    const area = (mon as unknown as { workArea?: { position: { x: number; y: number }; size: { width: number; height: number } } } | null)?.workArea;
    const wp = area?.position ?? mon?.position ?? { x: 0, y: 0 };
    const ws = area?.size ?? mon?.size ?? { width: 1e5, height: 1e5 };
    return {
      x: pos.x / f,
      y: pos.y / f,
      width: size.width / f,
      height: size.height / f,
      work: { x: wp.x / f, y: wp.y / f, width: ws.width / f, height: ws.height / f },
    };
  } catch (err) {
    console.warn("SlimePulse: could not read the window geometry", err);
    return browser();
  }
}

/**
 * Moves and resizes the pet window (logical px). `beforeMove` runs in the same tick as the move,
 * so the page can shift its content with it and the slime does not visibly jump.
 */
export async function setPetWindowRect(
  rect: { x: number; y: number; width: number; height: number },
  beforeMove?: () => void
): Promise<void> {
  if (!isTauriEnv()) {
    beforeMove?.();
    return;
  }
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const { PhysicalPosition, PhysicalSize } = await import("@tauri-apps/api/dpi");
    const win = getCurrentWindow();
    const f = await win.scaleFactor();
    const size = new PhysicalSize(Math.round(rect.width * f), Math.round(rect.height * f));
    const pos = new PhysicalPosition(Math.round(rect.x * f), Math.round(rect.y * f));
    const old = await win.outerSize();
    const growing = size.width >= old.width && size.height >= old.height;
    // Growing: resize first (the window extends right/down, nothing moves), then move.
    // Shrinking: move first, then cut the right/bottom off.
    if (growing) await win.setSize(size);
    const moved = win.setPosition(pos);
    beforeMove?.();
    await moved;
    if (!growing) await win.setSize(size);
  } catch (err) {
    console.warn("SlimePulse: could not move the pet window", err);
    beforeMove?.();
  }
}

/** Sends an event to every SlimePulse window (the pet and Slime Lab). */
export async function emitAppEvent(name: string, payload: unknown): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { emit } = await import("@tauri-apps/api/event");
    await emit(name, payload);
  } catch (err) {
    console.warn(`SlimePulse: could not send ${name}`, err);
  }
}

export async function listenAppEvent<T>(name: string, handler: (payload: T) => void): Promise<void> {
  if (!isTauriEnv()) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<T>(name, (e) => handler(e.payload));
}

export async function readClipboardText(): Promise<string> {
  if (isTauriEnv()) {
    const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
    return (await readText()) ?? "";
  }
  if (navigator.clipboard?.readText) {
    return navigator.clipboard.readText();
  }
  return "";
}

export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (isTauriEnv()) {
      const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
      await writeText(text);
      return true;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function getCreatorMode(): Promise<boolean | null> {
  return invokeSafe<boolean>("get_creator_mode");
}

export async function setCreatorMode(enabled: boolean): Promise<boolean | null> {
  return invokeSafe<boolean>("set_creator_mode", { enabled });
}

export async function saveClipFile(filename: string, base64Data: string): Promise<string | null> {
  return invokeSafe<string>("save_clip_file", { filename, base64Data });
}

export async function getCostCapUsd(): Promise<number | null> {
  return invokeSafe<number>("get_cost_cap_usd");
}

export async function setCostCapUsd(maxUsd: number): Promise<number | null> {
  return invokeSafe<number>("set_cost_cap_usd", { maxUsd });
}

export async function subscribeTauriEvents(handlers: {
  onAgentEvent: (payload: AgentEventPayload) => void;
  onHardware: (metrics: HardwareMetrics) => void;
  onPawTap: (tap: PawTapEvent) => void;
  onCursorPos: (pos: LocalCursorPos) => void;
  onToggleMute?: () => void;
  onCreatorMode?: (enabled: boolean) => void;
  onCostCap?: (cap: CostCapEvent) => void;
  onNativeFolderDrop?: (paths: string[]) => void;
}): Promise<void> {
  if (!isTauriEnv()) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<AgentEventPayload>("slimepulse://agent-event", (e) => handlers.onAgentEvent(e.payload));
  await listen<HardwareMetrics>("slimepulse://hardware-metrics", (e) => handlers.onHardware(e.payload));
  await listen<PawTapEvent>("slimepulse://paw-tap", (e) => handlers.onPawTap(e.payload));
  await listen<LocalCursorPos>("slimepulse://cursor-pos", (e) => handlers.onCursorPos(e.payload));
  if (handlers.onToggleMute) await listen("slimepulse://toggle-mute", () => handlers.onToggleMute?.());
  if (handlers.onCreatorMode) {
    await listen<boolean>("slimepulse://creator-mode", (e) => handlers.onCreatorMode?.(Boolean(e.payload)));
  }
  if (handlers.onCostCap) {
    await listen<CostCapEvent>("slimepulse://cost-cap", (e) => handlers.onCostCap?.(e.payload));
  }

  if (handlers.onNativeFolderDrop) {
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "drop" && event.payload.paths.length > 0) {
        handlers.onNativeFolderDrop?.(event.payload.paths);
      }
    });
  }
}
