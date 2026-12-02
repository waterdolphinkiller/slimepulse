import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

/**
 * Desktop body/face sync regression test.
 *
 * On the desktop app the jelly body is drawn by WebGL and the eyes, crown and belly items by the
 * 2D soft-body engine. They must share one geometry: if the WebGL body ignores the 2D engine's
 * hops, squash and wall-stick, the face and accessories drift off the body.
 * This runs the real SlimeRenderer with mock 2D/WebGL contexts and checks, frame by frame, that
 * the body the shader is told to draw sits exactly where the 2D engine anchors the face.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// --- tiny CommonJS loader for the TypeScript sources -------------------------------------------
function makeLoader(globals) {
  const cache = new Map();
  const load = (absPath) => {
    if (cache.has(absPath)) return cache.get(absPath).exports;
    const src = fs.readFileSync(absPath, "utf8");
    const js = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const mod = { exports: {} };
    cache.set(absPath, mod);
    const req = (spec) => load(path.resolve(path.dirname(absPath), spec));
    const sandbox = { module: mod, exports: mod.exports, require: req, Math, Date, Number, console, ...globals };
    vm.createContext(sandbox);
    vm.runInContext(js, sandbox);
    return mod.exports;
  };
  return load;
}

// --- mock contexts -----------------------------------------------------------------------------
function mock2dCanvas(w, h, log = null) {
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(
    { canvas: null },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (prop === "createRadialGradient" || prop === "createLinearGradient") return () => gradient;
        if (prop === "measureText") return () => ({ width: 0 });
        if (log && (prop === "roundRect" || prop === "ellipse")) return (...args) => log.push([prop, ...args]);
        return () => {};
      },
      set(target, prop, value) {
        target[prop] = value;
        return true;
      },
    }
  );
  const canvas = { width: w, height: h, getContext: () => ctx };
  ctx.canvas = canvas;
  return canvas;
}

function mockGlCanvas(w, h) {
  const uniforms = {};
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, COLOR_BUFFER_BIT: 5, TRIANGLES: 6,
    createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true,
    getShaderInfoLog: () => "", deleteShader() {}, createProgram: () => ({}), attachShader() {},
    linkProgram() {}, getProgramParameter: () => true, deleteProgram() {}, createVertexArray: () => ({}),
    getUniformLocation: (_p, name) => name, viewport() {}, clearColor() {}, clear() {}, useProgram() {},
    bindVertexArray() {}, enable() {}, blendFunc() {}, drawArrays() {},
    uniform1f: (n, a) => (uniforms[n] = [a]),
    uniform2f: (n, a, b) => (uniforms[n] = [a, b]),
    uniform3f: (n, a, b, c) => (uniforms[n] = [a, b, c]),
    uniform4f: (n, a, b, c, d) => (uniforms[n] = [a, b, c, d]),
  };
  const canvas = { width: w, height: h, getContext: (kind) => (kind === "webgl2" ? gl : null) };
  gl.canvas = canvas;
  return { canvas, uniforms };
}

// Camera of the fragment shader: ro = (0, 0.02, 2.35), rd = normalize(uv * 0.52, -1).
// A world point on the z = 0 plane at (x, y) is seen at uv = ((x, y - 0.02) / (0.52 * 2.35)).
const CAM = 0.52 * 2.35;
function worldToPx(x, y, w, h) {
  const half = Math.min(w, h) / 2;
  return { px: w / 2 + (x / CAM) * half, py: h / 2 - ((y - 0.02) / CAM) * half };
}

const snapshot = (state) => ({
  state, bubbleText: null, subagentCount: 0, sessions: [], approvalSession: null, digestingLabel: null,
  metrics: { cpuPercent: 0, memoryPercent: 0, gpuPercent: null, meetingStealth: false },
  lastPaw: "left", needsApproval: false, consecutiveErrors: 0, empathyMode: false,
});

const results = [];
function runTest(name, fn) {
  try {
    fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

function makeRenderer(log = null) {
  const W = 280;
  const H = 280;
  const gl = mockGlCanvas(560, 560);
  const document = { getElementById: (id) => (id === "gl-canvas" ? gl.canvas : null) };
  const load = makeLoader({ document });
  const { SlimeRenderer } = load(path.join(ROOT, "src/core/renderer.ts"));
  const { DEFAULT_DNA } = load(path.join(ROOT, "src/core/types.ts"));
  const r = new SlimeRenderer(mock2dCanvas(W, H, log));
  return { r, uniforms: gl.uniforms, W, H, DEFAULT_DNA };
}

console.log("Running SlimePulse desktop body/face sync suite...\n");

for (const state of ["IDLE", "AI_WORKING", "NEED_APPROVAL", "TASK_DONE", "AI_JUGGLING", "SLEEPING", "LAZY_SUSPECT"]) {
  runTest(`${state}: WebGL body follows the 2D body every frame`, () => {
    const { r, uniforms, W, H } = makeRenderer();
    const snap = snapshot(state);
    let now = 100_000;
    let maxLiftSeen = 0;
    for (let frame = 0; frame < 90; frame++) {
      now += 16;
      r.render(snap, now, 16);
      const g = r.getBodyGeometry();
      assert.ok(g, "renderer must expose the 2D body geometry");
      assert.equal(uniforms.uUseBody?.[0], 1, "shader must be told to use the 2D body geometry");
      const [bx, by, brx, bry] = uniforms.uBody;
      const c = worldToPx(bx, by, W, H);
      const top = worldToPx(bx, by + bry, W, H);
      const side = worldToPx(bx + brx, by, W, H);
      assert.ok(Math.abs(c.px - g.cx) < 0.5, `frame ${frame}: body x ${c.px.toFixed(1)} vs face anchor ${g.cx.toFixed(1)}`);
      assert.ok(Math.abs(c.py - g.cy) < 0.5, `frame ${frame}: body y ${c.py.toFixed(1)} vs face anchor ${g.cy.toFixed(1)}`);
      // the crown sits on the 2D top (cy - ry); the WebGL top must be there too
      assert.ok(Math.abs(top.py - (g.cy - g.ry)) < 0.5, `frame ${frame}: body top ${top.py.toFixed(1)} vs crown ${(g.cy - g.ry).toFixed(1)}`);
      assert.ok(Math.abs(side.px - (g.cx + g.rx)) < 0.5, `frame ${frame}: body width mismatch`);
      maxLiftSeen = Math.max(maxLiftSeen, g.liftY);
    }
    if (["NEED_APPROVAL", "TASK_DONE", "AI_JUGGLING"].includes(state)) {
      assert.ok(maxLiftSeen > 10, `${state} should hop (max lift ${maxLiftSeen.toFixed(1)}px)`);
    }
    if (state === "LAZY_SUSPECT") {
      assert.ok(maxLiftSeen < 1, `LAZY_SUSPECT leans in to inspect, it does not hop (max lift ${maxLiftSeen.toFixed(1)}px)`);
    }
  });
}

// The level-2 accessory is a pair of shades over the eyes. A suspicious slime must peer over them,
// or the squint and raised brow that make LAZY_SUSPECT readable are hidden.
runTest("Shades: a suspicious slime peers over them, other states wear them over the eyes", () => {
  const lensTop = (state) => {
    const log = [];
    const { r, DEFAULT_DNA } = makeRenderer(log);
    r.setDNA({ ...DEFAULT_DNA, accessory: "shades" });
    const snap = snapshot(state);
    let now = 100_000;
    const frames = [];
    for (let frame = 0; frame < 60; frame++) {
      now += 16;
      log.length = 0;
      r.render(snap, now, 16);
      const lenses = log.filter(([op, , , w, h]) => op === "roundRect" && w === 25 && h === 14);
      assert.equal(lenses.length, 2, `${state} frame ${frame}: expected two lenses, got ${lenses.length}`);
      const [left, right] = lenses.sort((a, b) => a[1] - b[1]);
      // the open right eye of the suspicious face: ellipse(ex, fy - 1, 5.6, 8)
      const eye = log.find(([op, , , rx, ry]) => op === "ellipse" && rx === 5.6 && ry === 8);
      frames.push({ left: left[2], right: right[2], cy: r.getBodyGeometry().cy, fy: eye ? eye[2] + 1 : null });
    }
    return frames;
  };

  const idle = lensTop("IDLE");
  const lazy = lensTop("LAZY_SUSPECT");
  for (const f of idle) assert.equal(f.left, f.right, "idle shades sit level");
  const avg = (fs, k) => fs.reduce((s, f) => s + (f[k] - f.cy), 0) / fs.length;
  const drop = avg(lazy, "left") - avg(idle, "left");
  assert.ok(drop > 9, `suspicious shades should slide down the face (moved ${drop.toFixed(1)}px)`);
  const withEye = lazy.filter((f) => f.fy !== null);
  assert.ok(withEye.length > 40, `the open suspicious eye should be drawn in most frames (${withEye.length}/60)`);
  for (const f of withEye) {
    // left squint slit is at fy + 1 (±2.4), right open eye spans fy - 9 .. fy + 7
    assert.ok(f.left >= f.fy + 3, `left lens top ${f.left.toFixed(1)} must be below the squint at ${(f.fy + 1).toFixed(1)}`);
    assert.ok(f.right >= f.fy + 4, `right lens top ${f.right.toFixed(1)} must leave the open eye visible`);
  }
});

runTest("Wall-stick: WebGL body moves to the wall with the face", () => {
  const { r, uniforms, W, H } = makeRenderer();
  const snap = snapshot("IDLE");
  let now = 100_000;
  r.render(snap, now, 16);
  r.flingToWall(240, -140);
  for (let frame = 0; frame < 20; frame++) {
    now += 16;
    r.render(snap, now, 16);
  }
  const g = r.getBodyGeometry();
  assert.notEqual(g.wallSide, 0, "slime should be stuck to a wall");
  const c = worldToPx(uniforms.uBody[0], uniforms.uBody[1], W, H);
  assert.ok(Math.abs(c.px - g.cx) < 0.5 && Math.abs(c.py - g.cy) < 0.5, "wall body must sit where the face is");
  assert.ok(c.px > W * 0.75, `stuck to the right wall, body x ${c.px.toFixed(1)}`);
});

runTest("Floor shadow stays on the ground and shrinks while hopping", () => {
  const { r, uniforms, W, H } = makeRenderer();
  const snap = snapshot("TASK_DONE");
  let now = 100_000;
  let sawSmallShadow = false;
  for (let frame = 0; frame < 90; frame++) {
    now += 16;
    r.render(snap, now, 16);
    const g = r.getBodyGeometry();
    const [fx, fy, scale] = uniforms.uFloor;
    const half = Math.min(W, H) / 2;
    const floorPy = H / 2 - fy * half;
    assert.ok(Math.abs(floorPy - (g.groundY + 5)) < 0.5, `shadow y ${floorPy.toFixed(1)} vs ground ${g.groundY + 5}`);
    assert.ok(Math.abs(W / 2 + fx * half - g.cx) < 0.5, "shadow is under the body");
    if (g.liftY > 20) {
      assert.ok(scale < 0.8, "shadow shrinks while the slime is in the air");
      sawSmallShadow = true;
    }
  }
  assert.ok(sawSmallShadow, "TASK_DONE jump should lift the body above 20px at least once");
});

runTest("Shader draws the body from uBody and the shadow from uFloor", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/core/webglSlimeEngine.ts"), "utf8");
  assert.ok(/uniform float uUseBody;/.test(src) && /uniform vec4\s+uBody;/.test(src) && /uniform vec3\s+uFloor;/.test(src));
  assert.ok(/if \(uUseBody > 0\.5\)/.test(src), "mapSlime must branch on uUseBody");
});

const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} body/face sync checks passed.`);
if (failed) process.exit(1);
