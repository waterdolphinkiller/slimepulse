import type { PetState, SessionRecord, SlimeDNA } from "./types.ts";
import { DEFAULT_DNA } from "./types.ts";
import type { StateSnapshot } from "./stateMachine.ts";
import { WebGLSlimeShader } from "./webglSlimeEngine.ts";
import type { SoulSnapshot } from "./livingSoul.ts";
import {
  DEFAULT_V2_OVERLAY,
  SoftBodySlimeEngine,
  type BellyCapsuleRect,
  type SlimeBodyGeometry,
  type SlimeV2Overlay,
} from "./slimeEngine.ts";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: "star" | "code" | "heart" | "steam" | "alert" | "zzz" | "droplet" | "gold";
  glyph?: string;
  color: string;
}

interface ToolBubble {
  id: number;
  label: string;
  glyph: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

export class SlimeRenderer {
  private canvas: HTMLCanvasElement;
  private glCanvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D;
  private slime: SoftBodySlimeEngine;
  private glShader: WebGLSlimeShader | null = null;
  private soulSnap: SoulSnapshot | undefined = undefined;
  private dna: SlimeDNA = { ...DEFAULT_DNA };
  private v2Overlay: SlimeV2Overlay = { ...DEFAULT_V2_OVERLAY };
  private particles: Particle[] = [];
  private toolBubbles: ToolBubble[] = [];
  private nextBubbleId = 1;
  private lastState: PetState = "IDLE";
  private particleCooldown = 0;
  private lookX = 0;
  private lookY = 0;
  private lastMouseX = -999;
  private lastMouseY = -999;
  public enableTypingRipples = true;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    this.ctx = ctx;
    this.slime = new SoftBodySlimeEngine();
    const glCanvas = typeof document !== "undefined" ? (document.getElementById("gl-canvas") as HTMLCanvasElement | null) : null;
    if (glCanvas) {
      this.glCanvas = glCanvas;
      this.glShader = WebGLSlimeShader.create(glCanvas);
    }
  }

  /** Returns the ordered canvas layers (`[glCanvas, overlayCanvas]` or `[overlayCanvas]`) for cards & clip capture. */
  public getLayers(): HTMLCanvasElement[] {
    return this.glCanvas && this.glShader ? [this.glCanvas, this.canvas] : [this.canvas];
  }

  public setDNA(dna: SlimeDNA): void {
    this.dna = { ...dna };
  }

  public setSoulSnapshot(snap: SoulSnapshot): void { this.soulSnap = snap; }

  public setV2Overlay(overlay: Partial<SlimeV2Overlay>): void {
    this.v2Overlay = { ...this.v2Overlay, ...overlay };
  }

  public flingToWall(vx: number, vy = -120): void {
    // Weight-scaled throw feel: heavier Token Stomach adds tactile mass & splash!
    const weight = Math.max(1.0, this.v2Overlay.fatnessScale || 1.0);
    this.slime.fling(vx * (1 + (weight - 1) * 0.45), vy * (1 + (weight - 1) * 0.25));
    this.spawnBurst("droplet", Math.round(5 * weight));
  }

  public triggerMergeGlow(): void {
    this.slime.triggerMergeGlow();
    this.spawnBurst("star", 6);
  }

  /** Spawns a clickable translucent tool bubble floating above the slime for zero-distraction wait fidgeting. */
  public spawnToolBubble(toolName: string): void {
    const clean = toolName.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    const glyph = /(read|grep|glob|find|search)/.test(lower)
      ? "🔍"
      : /(edit|write|patch|replace)/.test(lower)
        ? "🔧"
        : /(bash|powershell|shell|test|run)/.test(lower)
          ? "🧪"
          : /(mcp|web|fetch|http)/.test(lower)
            ? "🌐"
            : "⚡";
    if (this.toolBubbles.length >= 5) this.toolBubbles.shift();
    this.toolBubbles.push({
      id: this.nextBubbleId++,
      label: clean.slice(0, 10),
      glyph,
      x: this.canvas.width / 2 + (Math.random() - 0.5) * 96,
      y: this.canvas.height * 0.42 + (Math.random() - 0.5) * 26,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -0.22 - Math.random() * 0.16,
      r: 15,
      life: 0,
      maxLife: 14_000,
    });
  }

  /** Pops a floating tool bubble if clicked, returning its tool name and spawning a splash burst. */
  public hitTestToolBubble(localX: number, localY: number): string | null {
    for (let i = this.toolBubbles.length - 1; i >= 0; i -= 1) {
      const b = this.toolBubbles[i];
      if (Math.hypot(localX - b.x, localY - b.y) <= b.r + 5) {
        this.toolBubbles.splice(i, 1);
        for (let k = 0; k < 6; k += 1) {
          const ang = (k / 6) * Math.PI * 2;
          this.particles.push({
            x: b.x,
            y: b.y,
            vx: Math.cos(ang) * 2.1,
            vy: Math.sin(ang) * 2.1 - 0.6,
            life: 0,
            maxLife: 420,
            kind: "droplet",
            color: "#a7f3d0",
          });
        }
        this.slime.pokeAt(b.x, b.y, 18);
        return b.label;
      }
    }
    return null;
  }

  public triggerSplit(dir: -1 | 1 = 1, intensity = 1.0): void {
    this.slime.triggerSplit(dir, intensity);
    this.spawnBurst("droplet", Math.max(2, Math.round(4 * intensity)));
  }

  public triggerGulp(): void {
    this.slime.triggerGulp();
    this.spawnBurst("droplet", 3);
  }

  public triggerSpit(): void {
    this.slime.triggerSpit();
    this.spawnBurst("star", 4);
  }

  public triggerBurp(): void {
    this.slime.triggerBurp();
    this.spawnBurst("gold", 7);
  }

  public triggerDyeWave(rgb: [number, number, number]): void {
    this.slime.triggerDyeWave(rgb);
    this.spawnBurst("droplet", 5);
  }

  /** The body geometry of the last rendered frame (shared by the WebGL jelly and the 2D face). */
  public getBodyGeometry(): SlimeBodyGeometry | null {
    return this.slime.getBodyGeometry();
  }

  public hitTestBellyCapsule(localX: number, localY: number): BellyCapsuleRect | null {
    return this.slime.hitTestBellyCapsule(localX, localY);
  }

  public hitTestMiniSession(localX: number, localY: number): SessionRecord | null {
    return this.slime.hitTestMiniSession(localX, localY);
  }

  public setCursorLook(localX: number, localY: number): void {
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height * 0.56;
    this.lookX = Math.max(-1, Math.min(1, (localX - cx) / 90));
    this.lookY = Math.max(-1, Math.min(1, (localY - cy) / 90));

    if (this.lastMouseX > -500) {
      const speed = Math.hypot(localX - this.lastMouseX, localY - this.lastMouseY);
      if (this.isPointOnSlime(localX, localY)) {
        this.slime.pokeAt(localX, localY, speed);
      }
    }
    this.lastMouseX = localX;
    this.lastMouseY = localY;
  }

  public isPointOnSlime(localX: number, localY: number): boolean {
    if (this.slime.isStuckToWall()) return true;
    if (this.slime.hitTestMiniSession(localX, localY) !== null) return true;
    if (this.toolBubbles.some((b) => Math.hypot(localX - b.x, localY - b.y) <= b.r + 5)) return true;
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height - 76;
    const dx = (localX - cx) / 86;
    const dy = (localY - cy) / 72;
    return dx * dx + dy * dy <= 1.0;
  }

  public spawnTypingRipple(paw: "left" | "right"): void {
    this.slime.triggerTap(paw);
    if (!this.enableTypingRipples) return;
    const px = this.canvas.width / 2 + (paw === "left" ? -24 : 24);
    const py = this.canvas.height - 62;
    this.particles.push({
      x: px,
      y: py,
      vx: (Math.random() - 0.5) * 2.2,
      vy: -1.8 - Math.random() * 1.0,
      life: 0,
      maxLife: 460,
      kind: "droplet",
      color: "#86efac",
    });
  }

  public spawnBurst(kind: Particle["kind"], count = 5): void {
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height * 0.35;
    const codeGlyphs = ["{ }", "fn", "=>", "</>"];
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 68,
        y: cy + (Math.random() - 0.5) * 18,
        vx: kind === "zzz" ? 0.38 : (Math.random() - 0.5) * 1.9,
        vy: kind === "zzz" ? -0.52 : -1.0 - Math.random() * 1.4,
        life: 0,
        maxLife: kind === "zzz" ? 1500 : 850 + Math.random() * 450,
        kind,
        glyph: kind === "code" ? codeGlyphs[i % codeGlyphs.length] : kind === "zzz" ? "Z" : kind === "gold" ? "$" : undefined,
        color:
          kind === "heart"
            ? "#fb7185"
            : kind === "star" || kind === "gold"
            ? "#fde047"
            : kind === "steam"
            ? "#fb923c"
            : kind === "alert"
            ? "#ef4444"
            : "#bbf7d0",
      });
    }
  }

  public render(snapshot: StateSnapshot, now: number, dtMs: number): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (snapshot.state !== this.lastState) {
      this.lastState = snapshot.state;
      if (snapshot.state === "TASK_DONE") this.spawnBurst("star", 8);
      if (snapshot.state === "TASK_ERROR" && !snapshot.empathyMode) this.spawnBurst("steam", 7);
      if (snapshot.state === "PETTING") this.spawnBurst("heart", 5);
      if (snapshot.state === "NEED_APPROVAL") this.spawnBurst("alert", 3);
    }

    this.particleCooldown -= dtMs;
    if (this.particleCooldown <= 0) {
      if (snapshot.state === "AI_WORKING") {
        this.spawnBurst("code", 1);
        this.particleCooldown = 340;
      } else if (snapshot.state === "HIGH_LOAD") {
        this.spawnBurst("steam", 2);
        this.particleCooldown = 200;
      } else if (snapshot.state === "PETTING") {
        this.spawnBurst("heart", 1);
        this.particleCooldown = 480;
      } else if (snapshot.state === "SLEEPING") {
        this.spawnBurst("zzz", 1);
        this.particleCooldown = 1000;
      }
    }

    // Step the 2D soft body first: it decides where the body is this frame and draws the face,
    // crown and belly items on it. The WebGL jelly is then drawn from that same geometry.
    this.slime.render(this.ctx, snapshot, this.dna, now, dtMs, this.lookX, this.lookY, this.v2Overlay, this.soulSnap, Boolean(this.glShader));

    if (this.glShader) {
      const fx = this.slime.getShaderEffects();
      this.glShader.render({
        nowMs: now,
        dna: this.dna,
        overlay: this.v2Overlay,
        squash: Math.sin(now / 360) * 0.06,
        splitXNorm: fx.splitXNorm,
        pokeXNorm: fx.pokeXNorm,
        pokeYNorm: fx.pokeYNorm,
        pokeStrength: fx.pokeStrength,
        melt: fx.melt,
        wallSide: fx.wallSide,
        wallYNorm: 0,
        showGrid: false,
        body: this.slime.getBodyGeometry(),
      });
    }

    this.particles = this.particles.filter((p) => {
      p.life += dtMs;
      if (p.life >= p.maxLife) return false;
      p.x += p.vx;
      p.y += p.vy;
      if (p.kind === "droplet") p.vy += 0.08;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      this.ctx.save();
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = p.color;
      if (p.kind === "droplet") {
        this.ctx.beginPath();
        this.ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
        this.ctx.fill();
      } else if (p.kind === "code" || p.kind === "gold") {
        this.ctx.font = "bold 13px monospace";
        this.ctx.fillText(p.glyph ?? "$", p.x, p.y);
      } else if (p.kind === "zzz") {
        this.ctx.font = `bold ${11 + Math.round((p.life / p.maxLife) * 6)}px monospace`;
        this.ctx.fillText("Z", p.x, p.y);
      } else if (p.kind === "heart") {
        this.ctx.font = "14px sans-serif";
        this.ctx.fillText("♥", p.x, p.y);
      } else if (p.kind === "star") {
        this.ctx.font = "15px sans-serif";
        this.ctx.fillText("★", p.x, p.y);
      } else if (p.kind === "alert") {
        this.ctx.font = "bold 16px monospace";
        this.ctx.fillText("!", p.x, p.y);
      } else {
        this.ctx.beginPath();
        this.ctx.arc(p.x, p.y, 5 + (p.life / p.maxLife) * 5, 0, Math.PI * 2);
        this.ctx.fill();
      }
      this.ctx.restore();
      return true;
    });

    // Render interactive poppable tool bubbles (45s wait micro-fidgets)
    this.toolBubbles = this.toolBubbles.filter((b) => {
      b.life += dtMs;
      if (b.life >= b.maxLife) return false;
      const step = Math.min(2, dtMs / 16.67);
      b.x += (b.vx + Math.sin(now / 650 + b.id) * 0.25) * step;
      b.y += b.vy * step;
      b.x = Math.max(24, Math.min(this.canvas.width - 24, b.x));
      if (b.y < 38) {
        b.y = 38;
        b.vy = Math.abs(b.vy) * 0.4;
      }
      const fadeIn = Math.min(1, b.life / 260);
      const fadeOut = Math.min(1, (b.maxLife - b.life) / 900);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
      this.ctx.save();
      this.ctx.globalAlpha = alpha * 0.92;
      const grad = this.ctx.createRadialGradient(b.x - 4, b.y - 4, 2, b.x, b.y, b.r);
      grad.addColorStop(0, "rgba(236, 253, 245, 0.72)");
      grad.addColorStop(0.65, "rgba(52, 211, 153, 0.28)");
      grad.addColorStop(1, "rgba(16, 185, 129, 0.55)");
      this.ctx.fillStyle = grad;
      this.ctx.strokeStyle = "rgba(167, 243, 208, 0.85)";
      this.ctx.lineWidth = 1.4;
      this.ctx.beginPath();
      this.ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.font = "12px sans-serif";
      this.ctx.textAlign = "center";
      this.ctx.textBaseline = "middle";
      this.ctx.fillText(b.glyph, b.x, b.y + 0.5);
      this.ctx.restore();
      return true;
    });
  }
}
