import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * Pet size: the "Slime Size" setting scales the slime and resizes the pet window to match.
 * Checks the size rules, the move from the old 100% default, the window anchoring, and that the
 * page, the settings and the window permissions are wired for it.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const js = ts.transpileModule(read("src/core/petSize.ts"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const size = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

console.log("Running SlimePulse pet size suite...\n");

test("default is 75% and sits among the offered sizes", () => {
  assert.equal(size.DEFAULT_PET_SCALE, 0.75);
  assert.ok(size.PET_SIZES.includes(size.DEFAULT_PET_SCALE));
  assert.deepEqual([...size.PET_SIZES], [...size.PET_SIZES].sort((a, b) => a - b), "sizes are listed smallest first");
});

test("sizes are clamped to the offered range; junk falls back to the default", () => {
  assert.equal(size.clampPetScale(0.6), 0.6);
  assert.equal(size.clampPetScale("0.9"), 0.9);
  assert.equal(size.clampPetScale(0.1), 0.6);
  assert.equal(size.clampPetScale(9), 1.25);
  for (const junk of [undefined, null, "", "big", NaN, 0, -1]) assert.equal(size.clampPetScale(junk), 0.75, String(junk));
});

test("saved configs: the old 100% default moves to 75%, a size someone picked is kept", () => {
  assert.equal(size.migratePetScale({}), 0.75, "nothing saved");
  assert.equal(size.migratePetScale({ petScale: 1 }), 0.75, "old default");
  assert.equal(size.migratePetScale({ petScale: 1.25 }), 1.25, "old Large");
  assert.equal(size.migratePetScale({ petScale: 0.75 }), 0.75, "old Small");
  assert.equal(size.migratePetScale({ petScale: 1, petScaleVersion: 2 }), 1, "100% picked after the change stays");
  assert.equal(size.migratePetScale({ petScale: 0.6, petScaleVersion: 2 }), 0.6);
});

test("window side follows the size (280 px at 100%)", () => {
  assert.equal(size.petWindowSize(1), 280);
  assert.equal(size.petWindowSize(0.75), 210);
  assert.equal(size.petWindowSize(0.6), 168);
  assert.equal(size.petWindowSize(1.25), 350);
});

test("resizing keeps the slime's feet in place (bottom centre)", () => {
  const pos = { x: 1000, y: 500 };
  const big = { width: 420, height: 420 };
  const small = { width: 315, height: 315 };
  const next = size.anchoredPosition(pos, big, small);
  // window positions are whole physical pixels, so an odd width may round the centre by half a pixel
  assert.ok(Math.abs(next.x + small.width / 2 - (pos.x + big.width / 2)) <= 0.5, "same horizontal centre");
  assert.equal(next.y + small.height, pos.y + big.height, "same bottom edge");
  const back = size.anchoredPosition(next, small, big);
  assert.ok(Math.abs(back.x - pos.x) <= 1 && back.y === pos.y, "growing back returns to the same place");
});

test("page: only the slime is scaled, the bubble and menu stay readable", () => {
  const html = read("index.html");
  const layer = html.match(/<div id="pet-body-layer">([\s\S]*?)<\/div>/);
  assert.ok(layer, "index.html has #pet-body-layer");
  assert.match(layer[1], /id="gl-canvas"/);
  assert.match(layer[1], /id="pet-canvas"/);
  assert.doesNotMatch(layer[1], /speech-bubble|bubble-menu/);
  const css = read("src/style.css");
  assert.match(css, /#pet-body-layer\s*{[^}]*transform-origin:\s*0 0/);
  assert.match(css, /#bubble-menu\s*{[^}]*position:\s*absolute;[^}]*inset:\s*0/, "the bubble ring covers the whole (grown) window, unscaled");
  const main = read("src/main.ts");
  assert.match(main, /bodyLayerEl\.style\.transform = `scale\(\$\{sc\}\)`/);
  assert.match(main, /resizePetWindow\(petWindowSize\(sc\)/);
  assert.doesNotMatch(main, /isPointOnSlime\(pos\.x, pos\.y\)/, "hit test uses stage coordinates, not window ones");
});

test("settings offer every size, with the default marked", () => {
  const html = read("settings.html");
  const seg = html.match(/<div class="seg" id="scale-select">([\s\S]*?)<\/div>/)[1];
  const values = [...seg.matchAll(/name="scale" value="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(values, [...size.PET_SIZES]);
  const labels = seg.split("</label>");
  const def = labels.find((l) => l.includes('value="0.75"'));
  assert.match(def, /data-t="sizeDefault"/, "75% is marked as the default");
  assert.equal(labels.filter((l) => l.includes('data-t="sizeDefault"')).length, 1);
});

test("the window may resize and move itself", () => {
  const caps = JSON.parse(read("src-tauri/capabilities/default.json"));
  for (const p of ["core:window:allow-set-size", "core:window:allow-set-position", "core:window:allow-outer-position", "core:window:allow-outer-size"]) {
    assert.ok(caps.permissions.includes(p), p);
  }
});

const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} pet size checks passed.`);
if (failed) process.exit(1);
