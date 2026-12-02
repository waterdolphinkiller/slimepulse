import type { BubbleText } from "../core/i18n.ts";
import { bubblePositions, captionPosition, type MenuPlan } from "../core/menuLayout.ts";

export interface MenuEntry {
  id: string;
  icon: string;
  text: BubbleText;
  /** Shown after the name, e.g. "auto" for the night glow. */
  state?: string;
  /** Clicking the bubble opens these instead of running an action. */
  children?: MenuEntry[];
}

const POP_MS = 420;
const CLOSE_MS = 200;

/**
 * The right-click menu: jelly bubbles that pop out of the slime onto an arc, a caption that
 * names the bubble under the cursor, arrow keys and Esc. It only draws; main.ts sizes the window
 * (menuLayout.ts) and runs the picked action.
 */
export class BubbleMenu {
  private plan: MenuPlan | null = null;
  private stack: MenuEntry[][] = [];
  private caption: HTMLDivElement;
  private captionTitle: HTMLDivElement;
  private captionHint: HTMLDivElement;
  private closing: number | null = null;
  /** Bumped by every render and close, so a pop or focus queued by an older render is dropped. */
  private generation = 0;

  constructor(
    private root: HTMLDivElement,
    private hint: string,
    private backText: BubbleText,
    private onPick: (id: string) => void,
    private onDismiss: () => void
  ) {
    this.caption = document.createElement("div");
    this.caption.id = "bubble-caption";
    this.captionTitle = document.createElement("div");
    this.captionTitle.className = "cap-title";
    this.captionHint = document.createElement("div");
    this.captionHint.className = "cap-hint";
    this.caption.append(this.captionTitle, this.captionHint);
    root.appendChild(this.caption);
    root.addEventListener("keydown", (e) => this.onKey(e));
  }

  get isOpen(): boolean {
    return this.plan !== null;
  }

  setTexts(hint: string, backText: BubbleText): void {
    this.hint = hint;
    this.backText = backText;
  }

  /** Colours the bubbles like the slime ("r, g, b" strings). */
  setJelly(rgb: [number, number, number], deep: [number, number, number]): void {
    this.root.style.setProperty("--jelly", rgb.join(", "));
    this.root.style.setProperty("--jelly-deep", deep.join(", "));
  }

  open(entries: MenuEntry[], plan: MenuPlan): void {
    if (this.closing !== null) {
      clearTimeout(this.closing);
      this.closing = null;
    }
    this.plan = plan;
    this.stack = [entries];
    this.root.classList.remove("hidden");
    this.root.classList.toggle("below", plan.below);
    const cap = captionPosition(plan);
    this.caption.style.left = `${cap.x}px`;
    this.caption.style.top = `${cap.y}px`;
    this.render(entries);
  }

  /** Bubbles shrink back into the slime; resolves when they are gone. */
  close(): Promise<void> {
    if (!this.plan) return Promise.resolve();
    this.generation++;
    this.root.classList.remove("open");
    return new Promise((resolve) => {
      this.closing = window.setTimeout(() => {
        this.closing = null;
        this.plan = null;
        this.stack = [];
        this.root.classList.add("hidden");
        this.root.querySelectorAll(".jb-slot").forEach((s) => s.remove());
        resolve();
      }, reducedMotion() ? 0 : CLOSE_MS);
    });
  }

  /** True when the event target is a bubble (clicks anywhere else close the menu). */
  isBubble(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(".jelly-bubble") !== null;
  }

  private render(entries: MenuEntry[]): void {
    const plan = this.plan;
    if (!plan) return;
    const gen = ++this.generation;
    const current = () => gen === this.generation;
    this.root.classList.remove("open");
    this.root.querySelectorAll(".jb-slot").forEach((s) => s.remove());
    const nested = this.stack.length > 1;
    const shown = nested ? [{ id: "__back", icon: "↩", text: this.backText }, ...entries] : entries;
    const spots = bubblePositions(plan, shown.length);
    shown.forEach((entry, i) => {
      const slot = document.createElement("div");
      slot.className = "jb-slot";
      slot.style.left = `${spots[i].x}px`;
      slot.style.top = `${spots[i].y}px`;
      // Each bubble pops out of the slime's middle and flies to its place, one after another.
      slot.style.setProperty("--fx", `${plan.centerX - spots[i].x}px`);
      slot.style.setProperty("--fy", `${plan.centerY - spots[i].y}px`);
      slot.style.setProperty("--delay", `${i * 28}ms`);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = entry.id === "__back" ? "jelly-bubble back" : "jelly-bubble";
      btn.dataset.action = entry.id;
      const name = entry.state ? `${entry.text.label} · ${entry.state}` : entry.text.label;
      btn.setAttribute("aria-label", name);
      btn.setAttribute("role", "menuitem");
      const icon = document.createElement("span");
      icon.className = "jb-icon";
      icon.textContent = entry.icon;
      btn.appendChild(icon);
      if (entry.state) {
        const tag = document.createElement("span");
        tag.className = "jb-state";
        tag.textContent = entry.state;
        btn.appendChild(tag);
      }
      const show = () => this.showCaption(name, entry.text.hint);
      btn.addEventListener("mouseenter", show);
      btn.addEventListener("focus", show);
      btn.addEventListener("mouseleave", () => this.showCaption("", this.hint));
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (entry.id === "__back") {
          this.stack.pop();
          this.render(this.stack[this.stack.length - 1]);
        } else if (entry.children) {
          this.stack.push(entry.children);
          this.render(entry.children);
        } else {
          this.onPick(entry.id);
        }
      });
      slot.appendChild(btn);
      this.root.appendChild(slot);
    });
    this.showCaption("", this.hint);
    // Two frames so the start position is painted before the pop transition runs.
    // A close or a newer render in between (Esc out of a sub-menu, then Esc again) cancels both.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (current()) this.root.classList.add("open");
    }));
    window.setTimeout(() => {
      if (current()) this.root.querySelector<HTMLButtonElement>(".jelly-bubble")?.focus({ preventScroll: true });
    }, reducedMotion() ? 0 : POP_MS);
  }

  private showCaption(title: string, hint: string): void {
    this.captionTitle.textContent = title;
    this.captionHint.textContent = hint;
    this.caption.classList.toggle("empty", !title && !hint);
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.plan) return;
    const bubbles = [...this.root.querySelectorAll<HTMLButtonElement>(".jelly-bubble")];
    const at = bubbles.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      if (this.stack.length > 1) {
        this.stack.pop();
        this.render(this.stack[this.stack.length - 1]);
      } else {
        this.onDismiss();
      }
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      bubbles[(at + 1 + bubbles.length) % bubbles.length]?.focus();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      bubbles[(at - 1 + bubbles.length) % bubbles.length]?.focus();
    }
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
