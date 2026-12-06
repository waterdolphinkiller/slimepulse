import { sanitizeCardText } from "./cardExporter.ts";

export interface ClipCaptureGate {
  isQuietIdle: boolean;
  ecoMode: boolean;
  meetingStealth: boolean;
  batteryPercent: number | null;
  isCharging: boolean | null;
}

export interface ClipFrame {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  timestampMs: number;
}

export interface ClipExportOptions {
  claimText?: string;
  bustedText?: string;
  caughtAtMs?: number;
  fps?: number;
}

export interface EncodedClip {
  mimeType: "image/gif" | "video/webm";
  ext: "gif" | "webm";
  bytes: Uint8Array;
  base64: string;
  frameCount: number;
  width: number;
  height: number;
}

export interface ClipRecorderOptions {
  width?: number;
  height?: number;
  maxFrames?: number;
  captureIntervalMs?: number;
}

export const DEFAULT_CLIP_WIDTH = 240;
export const DEFAULT_CLIP_HEIGHT = 240;
export const DEFAULT_CLIP_MAX_FRAMES = 80; // 8 seconds @ 10 FPS
export const DEFAULT_CLIP_INTERVAL_MS = 100; // ~10 FPS

/**
 * Auto-pauses clip frame capture during 20 FPS idle mode, ecoMode, meetingStealth,
 * or discharging battery <= 20% so background overhead stays strictly zero.
 */
export function shouldPauseClipCapture(gate: ClipCaptureGate): boolean {
  if (gate.isQuietIdle || gate.ecoMode || gate.meetingStealth) return true;
  if (gate.isCharging === false && typeof gate.batteryPercent === "number" && gate.batteryPercent <= 20) {
    return true;
  }
  return false;
}

export function sanitizeClipCaption(raw?: string | null, maxLen = 34): string {
  const clean = sanitizeCardText(raw).replace(/[^\x20-\x7E]/g, "").trim();
  return clean.slice(0, maxLen);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += CHARS[(triplet >> 18) & 63];
    out += CHARS[(triplet >> 12) & 63];
    out += i + 1 < len ? CHARS[(triplet >> 6) & 63] : "=";
    out += i + 2 < len ? CHARS[triplet & 63] : "=";
  }
  return out;
}

// -----------------------------------------------------------------------------
// Deterministic 256-color Global Color Table + O(1) RGB444 LUT
// -----------------------------------------------------------------------------

const SIGNATURE_COLORS: ReadonlyArray<[number, number, number]> = [
  [9, 19, 31],     // 240: dark studio backdrop
  [15, 23, 42],    // 241: top caption bar
  [34, 197, 94],   // 242: emerald jelly mid
  [74, 222, 128],  // 243: emerald bright
  [134, 239, 172], // 244: emerald highlight
  [21, 128, 61],   // 245: emerald deep
  [6, 182, 212],   // 246: cyber aqua
  [236, 72, 153],  // 247: sakura pink
  [251, 191, 36],  // 248: amber truth alert
  [180, 83, 9],    // 249: amber banner
  [220, 38, 38],   // 250: crimson red
  [153, 27, 27],   // 251: busted banner dark red
  [248, 113, 113], // 252: soft red glow
  [56, 189, 248],  // 253: sky cyan
  [168, 85, 247],  // 254: detox violet
  [254, 243, 199], // 255: warm cream text
];

let cachedPalette: Uint8Array | null = null;
let cachedRgb444Lut: Uint8Array | null = null;

export function getDeterministicGifPalette(): Uint8Array {
  if (cachedPalette) return cachedPalette;
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  // 0..215: 6x6x6 uniform RGB cube
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 6; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        pal[idx * 3] = Math.round((r * 255) / 5);
        pal[idx * 3 + 1] = Math.round((g * 255) / 5);
        pal[idx * 3 + 2] = Math.round((b * 255) / 5);
        idx += 1;
      }
    }
  }
  // 216..239: 24 grayscale steps
  for (let i = 0; i < 24; i += 1) {
    const v = Math.round(((i + 1) * 255) / 25);
    pal[idx * 3] = v;
    pal[idx * 3 + 1] = v;
    pal[idx * 3 + 2] = v;
    idx += 1;
  }
  // 240..255: 16 SlimePulse accents
  for (const [r, g, b] of SIGNATURE_COLORS) {
    pal[idx * 3] = r;
    pal[idx * 3 + 1] = g;
    pal[idx * 3 + 2] = b;
    idx += 1;
  }
  cachedPalette = pal;
  return pal;
}

function getRgb444Lut(): Uint8Array {
  if (cachedRgb444Lut) return cachedRgb444Lut;
  const pal = getDeterministicGifPalette();
  const lut = new Uint8Array(16 * 16 * 16);
  for (let r4 = 0; r4 < 16; r4 += 1) {
    const r = (r4 << 4) | r4;
    for (let g4 = 0; g4 < 16; g4 += 1) {
      const g = (g4 << 4) | g4;
      for (let b4 = 0; b4 < 16; b4 += 1) {
        const b = (b4 << 4) | b4;
        let bestIdx = 0;
        let bestDist = 0x7fffffff;
        for (let i = 0; i < 256; i += 1) {
          const dr = r - pal[i * 3];
          const dg = g - pal[i * 3 + 1];
          const db = b - pal[i * 3 + 2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
            if (d === 0) break;
          }
        }
        lut[(r4 << 8) | (g4 << 4) | b4] = bestIdx;
      }
    }
  }
  cachedRgb444Lut = lut;
  return lut;
}

function quantizeRgbaToIndices(rgba: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const lut = getRgb444Lut();
  const out = new Uint8Array(pixelCount);
  const bgR = 9;
  const bgG = 19;
  const bgB = 31;
  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const a = rgba[o + 3];
    let r = rgba[o];
    let g = rgba[o + 1];
    let b = rgba[o + 2];
    if (a < 255) {
      const inv = 255 - a;
      r = (r * a + bgR * inv) >> 8;
      g = (g * a + bgG * inv) >> 8;
      b = (b * a + bgB * inv) >> 8;
    }
    out[i] = lut[((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)];
  }
  return out;
}

// -----------------------------------------------------------------------------
// Minimal 3x5 pixel font for headless RGBA banner stamping (fallback when no DOM Canvas)
// -----------------------------------------------------------------------------

const FONT_3X5: Record<string, number> = {
  A: 0b010101111101101, B: 0b110101110101110, C: 0b011100100100011, D: 0b110101101101110,
  E: 0b111100110100111, F: 0b111100110100100, G: 0b011100101101011, H: 0b101101111101101,
  I: 0b111010010010111, J: 0b001001001101010, K: 0b101101110101101, L: 0b100100100100111,
  M: 0b101111101101101, N: 0b110101101101101, O: 0b010101101101010, P: 0b110101110100100,
  Q: 0b010101101011001, R: 0b110101110101101, S: 0b011100010001110, T: 0b111010010010010,
  U: 0b101101101101111, V: 0b101101101101010, W: 0b101101101111101, X: 0b101101010101101,
  Y: 0b101101010010010, Z: 0b111001010100111,
  "0": 0b111101101101111, "1": 0b010110010010111, "2": 0b110001010100111, "3": 0b110001010001110,
  "4": 0b101101111001001, "5": 0b111100110001110, "6": 0b011100111101111, "7": 0b111001010010010,
  "8": 0b111101111101111, "9": 0b111101111001110,
  ":": 0b000010000010000, ".": 0b000000000000010, "-": 0b000000111000000, "$": 0b011110010011110,
  "!": 0b010010010000010, "|": 0b010010010010010, "/": 0b001001010100100, "%": 0b101001010100101,
  " ": 0,
};

function stampBannerIntoRgba(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  topText: string,
  bottomText: string,
  isBustedPhase: boolean
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcRgba);
  const barH = Math.max(11, Math.min(26, Math.round(height * 0.11)));

  const fillBand = (yStart: number, yEnd: number, r: number, g: number, b: number) => {
    for (let y = Math.max(0, yStart); y < Math.min(height, yEnd); y += 1) {
      for (let x = 0; x < width; x += 1) {
        const o = (y * width + x) * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = 255;
      }
    }
  };

  const drawPixelText = (text: string, yTop: number, r: number, g: number, b: number) => {
    const up = text.toUpperCase();
    const scale = barH >= 20 ? 2 : 1;
    const charW = 4 * scale;
    const maxChars = Math.max(1, Math.floor((width - 8) / charW));
    const shown = up.slice(0, maxChars);
    const totalW = shown.length * charW - scale;
    const startX = Math.max(4, Math.floor((width - totalW) / 2));
    const startY = yTop + Math.max(1, Math.floor((barH - 5 * scale) / 2));
    for (let ci = 0; ci < shown.length; ci += 1) {
      const bits = FONT_3X5[shown[ci]] ?? 0;
      if (!bits) continue;
      for (let gy = 0; gy < 5; gy += 1) {
        for (let gx = 0; gx < 3; gx += 1) {
          if ((bits & (1 << (14 - (gy * 3 + gx)))) === 0) continue;
          for (let sy = 0; sy < scale; sy += 1) {
            for (let sx = 0; sx < scale; sx += 1) {
              const px = startX + ci * charW + gx * scale + sx;
              const py = startY + gy * scale + sy;
              if (px >= 0 && px < width && py >= 0 && py < height) {
                const o = (py * width + px) * 4;
                out[o] = r;
                out[o + 1] = g;
                out[o + 2] = b;
                out[o + 3] = 255;
              }
            }
          }
        }
      }
    }
  };

  // Top bar: Claim banner
  fillBand(0, barH, 15, 23, 42);
  drawPixelText(topText, 0, 224, 242, 254);

  // Bottom bar: BUSTED banner (or Watching banner pre-catch)
  if (isBustedPhase) {
    fillBand(height - barH, height, 153, 27, 27);
    drawPixelText(bottomText, height - barH, 254, 243, 199);
  } else {
    fillBand(height - barH, height, 15, 36, 46);
    drawPixelText("SLIMEPULSE TRUTH CORE", height - barH, 134, 239, 172);
  }

  return out;
}

function renderBannerOnCanvas(
  frame: ClipFrame,
  topText: string,
  bottomText: string,
  isBustedPhase: boolean
): Uint8ClampedArray {
  if (typeof document === "undefined") {
    return stampBannerIntoRgba(frame.rgba, frame.width, frame.height, topText, bottomText, isBustedPhase);
  }
  const c = document.createElement("canvas");
  c.width = frame.width;
  c.height = frame.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx || typeof ImageData === "undefined") {
    return stampBannerIntoRgba(frame.rgba, frame.width, frame.height, topText, bottomText, isBustedPhase);
  }
  try {
    const imgData = new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height);
    ctx.putImageData(imgData, 0, 0);
  } catch {
    return stampBannerIntoRgba(frame.rgba, frame.width, frame.height, topText, bottomText, isBustedPhase);
  }
  const barH = Math.max(20, Math.min(28, Math.round(frame.height * 0.11)));

  // Top Claim banner
  ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
  ctx.fillRect(0, 0, frame.width, barH);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(0, barH - 1, frame.width, 1);
  ctx.fillStyle = "#f0f9ff";
  ctx.font = `bold ${Math.max(10, Math.round(barH * 0.48))}px ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(topText, frame.width / 2, barH / 2 + 0.5, frame.width - 12);

  // Bottom BUSTED banner
  const by = frame.height - barH;
  ctx.fillStyle = isBustedPhase ? "rgba(153, 27, 27, 0.96)" : "rgba(15, 36, 46, 0.94)";
  ctx.fillRect(0, by, frame.width, barH);
  ctx.fillStyle = isBustedPhase ? "#fbbf24" : "#4ade80";
  ctx.fillRect(0, by, frame.width, 1.5);
  ctx.fillStyle = isBustedPhase ? "#fef3c7" : "#a7f3d0";
  ctx.fillText(
    isBustedPhase ? bottomText : "SLIMEPULSE TRUTH CORE · WATCHING",
    frame.width / 2,
    by + barH / 2 + 0.5,
    frame.width - 12
  );

  return ctx.getImageData(0, 0, frame.width, frame.height).data;
}

// -----------------------------------------------------------------------------
// Pure-JS Spec-Compliant GIF89a LZW Encoder
// -----------------------------------------------------------------------------

function lzwEncodeGif(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxCodeLimit = 4096;

  // Dynamic byte buffer for sub-blocked LZW stream
  const outBytes: number[] = [];
  const block = new Uint8Array(255);
  let blockLen = 0;

  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen > 0) {
      outBytes.push(blockLen);
      for (let i = 0; i < blockLen; i += 1) outBytes.push(block[i]);
      blockLen = 0;
    }
  };

  const pushByte = (b: number) => {
    block[blockLen++] = b & 0xff;
    if (blockLen === 255) flushBlock();
  };

  const emitCode = (code: number, size: number) => {
    bitBuf |= (code << bitCount);
    bitCount += size;
    while (bitCount >= 8) {
      pushByte(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  // Open-addressing integer hash table (size 8191, prime > 4096 * 1.9)
  const TABLE_SIZE = 8191;
  const keys = new Int32Array(TABLE_SIZE);
  const vals = new Int16Array(TABLE_SIZE);
  keys.fill(-1);

  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let ent = indices[0];
    for (let i = 1; i < indices.length; i += 1) {
      const c = indices[i];
      const fcode = (ent << 8) | c;
      let slot = ((ent << 5) ^ c) % TABLE_SIZE;
      if (slot < 0) slot += TABLE_SIZE;
      let found = -1;
      while (keys[slot] !== -1) {
        if (keys[slot] === fcode) {
          found = vals[slot];
          break;
        }
        slot += 1;
        if (slot >= TABLE_SIZE) slot = 0;
      }

      if (found !== -1) {
        ent = found;
      } else {
        emitCode(ent, codeSize);
        if (nextCode < maxCodeLimit) {
          keys[slot] = fcode;
          vals[slot] = nextCode;
          nextCode += 1;
          // GIF LZW deferred code size increment (matches decoder lag by 1 code)
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize += 1;
          }
        } else {
          emitCode(clearCode, codeSize);
          keys.fill(-1);
          nextCode = eoiCode + 1;
          codeSize = minCodeSize + 1;
        }
        ent = c;
      }
    }
    emitCode(ent, codeSize);
  }

  emitCode(eoiCode, codeSize);
  if (bitCount > 0) {
    pushByte(bitBuf & 0xff);
    bitBuf = 0;
    bitCount = 0;
  }
  flushBlock();
  outBytes.push(0x00); // Block terminator
  return new Uint8Array(outBytes);
}

/**
 * Deterministically encodes an array of RGBA frames into a looping Animated GIF89a binary.
 */
export function encodeAnimatedGif89a(
  frames: ReadonlyArray<{ width: number; height: number; rgba: Uint8ClampedArray; delayCs?: number }>,
  defaultDelayCs = 10
): Uint8Array {
  if (frames.length === 0) return new Uint8Array(0);
  const width = Math.max(1, frames[0].width);
  const height = Math.max(1, frames[0].height);
  const palette = getDeterministicGifPalette();

  const chunks: Uint8Array[] = [];
  const push = (arr: number[] | Uint8Array) => {
    chunks.push(arr instanceof Uint8Array ? arr : new Uint8Array(arr));
  };

  // 1. Header: GIF89a
  push([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

  // 2. Logical Screen Descriptor (256-color Global Color Table -> packed 0xF7)
  push([
    width & 0xff, (width >> 8) & 0xff,
    height & 0xff, (height >> 8) & 0xff,
    0xf7,
    240, // background index (dark studio backdrop)
    0x00,
  ]);

  // 3. Global Color Table (768 bytes)
  push(palette);

  // 4. Netscape 2.0 Infinite Loop Extension
  push([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, // NETSCAPE2.0
    0x03, 0x01, 0x00, 0x00, 0x00,
  ]);

  const pixelCount = width * height;
  for (const f of frames) {
    const delayCs = Math.max(2, Math.min(600, Math.round(f.delayCs ?? defaultDelayCs)));
    // Graphic Control Extension (disposal=1, no transparency)
    push([
      0x21, 0xf9, 0x04,
      0x04,
      delayCs & 0xff, (delayCs >> 8) & 0xff,
      0x00,
      0x00,
    ]);
    // Image Descriptor
    push([
      0x2c,
      0x00, 0x00,
      0x00, 0x00,
      width & 0xff, (width >> 8) & 0xff,
      height & 0xff, (height >> 8) & 0xff,
      0x00,
    ]);
    // Table-Based Image Data (LZW minCodeSize = 8)
    push([0x08]);
    const indices = quantizeRgbaToIndices(f.rgba, pixelCount);
    push(lzwEncodeGif(indices, 8));
  }

  // 5. Trailer
  push([0x3b]);

  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}

// -----------------------------------------------------------------------------
// Rolling 8-Second Circular Frame Ring-Buffer
// -----------------------------------------------------------------------------

export class ClipRecorder {
  public readonly width: number;
  public readonly height: number;
  public readonly maxFrames: number;
  public readonly captureIntervalMs: number;

  private ring: ClipFrame[] = [];
  private lastCaptureMs = 0;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;

  constructor(opts: ClipRecorderOptions = {}) {
    this.width = Math.max(32, Math.round(opts.width ?? DEFAULT_CLIP_WIDTH));
    this.height = Math.max(32, Math.round(opts.height ?? DEFAULT_CLIP_HEIGHT));
    this.maxFrames = Math.max(2, Math.round(opts.maxFrames ?? DEFAULT_CLIP_MAX_FRAMES));
    this.captureIntervalMs = Math.max(33, Math.round(opts.captureIntervalMs ?? DEFAULT_CLIP_INTERVAL_MS));
  }

  public getFrameCount(): number {
    return this.ring.length;
  }

  public getFrames(): readonly ClipFrame[] {
    return this.ring;
  }

  public clear(): void {
    this.ring = [];
    this.lastCaptureMs = 0;
  }

  /** Directly appends a raw RGBA frame (used by headless tests and custom pipelines). */
  public pushRgbaFrame(
    rgba: Uint8ClampedArray,
    width = this.width,
    height = this.height,
    timestampMs = Date.now()
  ): void {
    const copy = new Uint8ClampedArray(rgba);
    if (this.ring.length >= this.maxFrames) {
      this.ring.shift();
    }
    this.ring.push({ width, height, rgba: copy, timestampMs });
    this.lastCaptureMs = timestampMs;
  }

  /**
   * Captures a lightweight composite frame from `[glCanvas, overlayCanvas]` into the 8s ring buffer
   * at ~10 FPS. Automatically skips capture when idle (20 FPS), ecoMode, meetingStealth, or low battery.
   */
  public captureIfReady(
    layers: HTMLCanvasElement[],
    nowMs: number,
    gate: ClipCaptureGate
  ): boolean {
    if (shouldPauseClipCapture(gate)) return false;
    if (this.lastCaptureMs > 0 && nowMs - this.lastCaptureMs < this.captureIntervalMs) return false;
    if (layers.length === 0 || typeof document === "undefined") return false;

    if (!this.scratchCanvas) {
      this.scratchCanvas = document.createElement("canvas");
      this.scratchCanvas.width = this.width;
      this.scratchCanvas.height = this.height;
      this.scratchCtx = this.scratchCanvas.getContext("2d", { willReadFrequently: true });
    }
    const ctx = this.scratchCtx;
    if (!ctx) return false;

    // Dark studio backdrop so translucent 3D Snell-refracted jelly stays crisp on any platform
    ctx.fillStyle = "#09131f";
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle inset so top/bottom clip-only banners never slice the slime's crown or feet
    const padY = Math.round(this.height * 0.08);
    const drawH = this.height - padY * 2;
    const drawW = drawH;
    const padX = Math.round((this.width - drawW) / 2);

    for (const layer of layers) {
      try {
        ctx.drawImage(layer, padX, padY, drawW, drawH);
      } catch {
        /* ignore transient lost WebGL context */
      }
    }

    try {
      const img = ctx.getImageData(0, 0, this.width, this.height);
      this.pushRgbaFrame(img.data, this.width, this.height, nowMs);
      return true;
    } catch {
      return false;
    }
  }

  /** Exports the rolling buffer as a deterministic Animated GIF89a with clip-only caption banners. */
  public exportGif(options: ClipExportOptions = {}): EncodedClip | null {
    if (this.ring.length === 0) return null;
    const fps = Math.max(4, Math.min(20, options.fps ?? Math.round(1000 / this.captureIntervalMs)));
    const defaultDelayCs = Math.max(5, Math.round(100 / fps));
    const claimText = sanitizeClipCaption(options.claimText || "CLAIM: ALL TESTS PASS", 32) || "CLAIM: ALL TESTS PASS";
    const bustedText = sanitizeClipCaption(options.bustedText || "BUSTED: STALE CLAIM", 32) || "BUSTED: STALE CLAIM";
    const caughtAt = typeof options.caughtAtMs === "number" ? options.caughtAtMs : -1;

    const rendered = this.ring.map((frame, i) => {
      const isBustedPhase = caughtAt < 0 ? true : frame.timestampMs >= caughtAt || i >= Math.floor(this.ring.length * 0.55);
      const next = this.ring[i + 1];
      const dtCs = next ? Math.max(5, Math.min(40, Math.round((next.timestampMs - frame.timestampMs) / 10))) : defaultDelayCs;
      return {
        width: frame.width,
        height: frame.height,
        rgba: renderBannerOnCanvas(frame, claimText, bustedText, isBustedPhase),
        delayCs: dtCs,
      };
    });

    const bytes = encodeAnimatedGif89a(rendered, defaultDelayCs);
    return {
      mimeType: "image/gif",
      ext: "gif",
      bytes,
      base64: uint8ToBase64(bytes),
      frameCount: rendered.length,
      width: rendered[0].width,
      height: rendered[0].height,
    };
  }

  /** Optional WebM export via browser MediaRecorder when supported by the runtime. */
  public async exportWebm(options: ClipExportOptions = {}): Promise<EncodedClip | null> {
    if (
      this.ring.length === 0 ||
      typeof document === "undefined" ||
      typeof MediaRecorder === "undefined"
    ) {
      return null;
    }
    const mimeCandidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return null;

    const first = this.ring[0];
    const outCanvas = document.createElement("canvas");
    outCanvas.width = first.width;
    outCanvas.height = first.height;
    const ctx = outCanvas.getContext("2d");
    const captureStream = (outCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream;
    if (!ctx || typeof captureStream !== "function") return null;

    const fps = Math.max(4, Math.min(20, options.fps ?? Math.round(1000 / this.captureIntervalMs)));
    const claimText = sanitizeClipCaption(options.claimText || "CLAIM: ALL TESTS PASS", 32) || "CLAIM: ALL TESTS PASS";
    const bustedText = sanitizeClipCaption(options.bustedText || "BUSTED: STALE CLAIM", 32) || "BUSTED: STALE CLAIM";
    const caughtAt = typeof options.caughtAtMs === "number" ? options.caughtAtMs : -1;

    const stream = captureStream.call(outCanvas, fps);
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
    });

    recorder.start();
    const frameMs = Math.round(1000 / fps);
    for (let i = 0; i < this.ring.length; i += 1) {
      const frame = this.ring[i];
      const isBustedPhase = caughtAt < 0 ? true : frame.timestampMs >= caughtAt || i >= Math.floor(this.ring.length * 0.55);
      const rgba = renderBannerOnCanvas(frame, claimText, bustedText, isBustedPhase);
      if (typeof ImageData !== "undefined") {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), frame.width, frame.height), 0, 0);
      }
      await new Promise((r) => setTimeout(r, frameMs));
    }
    recorder.stop();
    const blob = await done;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      mimeType: "video/webm",
      ext: "webm",
      bytes,
      base64: uint8ToBase64(bytes),
      frameCount: this.ring.length,
      width: first.width,
      height: first.height,
    };
  }
}

export function downloadEncodedClip(clip: EncodedClip, filename: string): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return false;
  const blob = new Blob([clip.bytes as BlobPart], { type: clip.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
