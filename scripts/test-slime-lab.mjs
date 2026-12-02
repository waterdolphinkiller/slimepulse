/**
 * The bubble ring menu, night-mode cycle, slime share codes, Slime Lab's Connect logic and its
 * page wiring. The TypeScript modules are transpiled into a temp folder and imported from there.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const out = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-lab-"));
for (const file of fs.readdirSync(path.join(ROOT, "src/core"))) {
  if (!file.endsWith(".ts")) continue;
  const js = ts.transpileModule(read(`src/core/${file}`), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, rewriteRelativeImportExtensions: true },
  }).outputText;
  fs.writeFileSync(path.join(out, file.replace(/\.ts$/, ".js")), js);
}
const load = (name) => import(pathToFileURL(path.join(out, `${name}.js`)).href);
const menu = await load("menuLayout");
const night = await load("nightMode");
const dna = await load("dnaCode");
const connect = await load("connect");
const lab = await load("labStrings");

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  [FAIL] ${name}: ${err.message}`);
  }
};

const screen = { x: 0, y: 0, width: 1920, height: 1040 };
const inside = (p, plan) => p.x - menu.BUBBLE_PX / 2 >= 0 && p.y - menu.BUBBLE_PX / 2 >= 0 && p.x + menu.BUBBLE_PX / 2 <= plan.width && p.y + menu.BUBBLE_PX / 2 <= plan.height;

test("menu: eight bubbles fit over a slime in the middle of the screen, without touching", () => {
  const plan = menu.planMenu({ side: 210, scale: 0.75, win: { x: 800, y: 600 }, work: screen, count: 8 });
  assert.equal(plan.below, false);
  const pts = menu.bubblePositions(plan, 8);
  assert.equal(pts.length, 8);
  for (const p of pts) assert.ok(inside(p, plan), `bubble at ${p.x},${p.y} leaves the ${plan.width}x${plan.height} window`);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(pts[i].x > pts[i - 1].x, "left to right");
    assert.ok(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) >= menu.BUBBLE_PX, "neighbours do not overlap");
  }
  // The slime stays where it was on screen: window moves by exactly the layer shift.
  assert.equal(plan.left + plan.shiftX, 800);
  assert.equal(plan.top + plan.shiftY, 600);
});

test("menu: near the top of the screen the ring hangs under the slime", () => {
  const plan = menu.planMenu({ side: 210, scale: 0.75, win: { x: 800, y: 4 }, work: screen, count: 8 });
  assert.equal(plan.below, true);
  assert.ok(plan.top >= screen.y);
  for (const p of menu.bubblePositions(plan, 8)) assert.ok(inside(p, plan));
  const xs = menu.bubblePositions(plan, 8).map((p) => p.x);
  assert.deepEqual(xs, [...xs].sort((a, b) => a - b), "still reads left to right");
});

test("menu: at the screen edges the window stays on screen", () => {
  for (const x of [0, 1920 - 210]) {
    const plan = menu.planMenu({ side: 210, scale: 0.75, win: { x, y: 500 }, work: screen, count: 8 });
    assert.ok(plan.left >= 0 && plan.left + plan.width <= 1920, `left ${plan.left} width ${plan.width}`);
    for (const p of menu.bubblePositions(plan, 8)) assert.ok(inside(p, plan));
  }
});

test("menu: a sub-menu keeps the spacing and gathers at the top", () => {
  const plan = menu.planMenu({ side: 280, scale: 1, win: { x: 800, y: 500 }, work: screen, count: 8 });
  const sub = menu.bubblePositions(plan, 4);
  const mid = (sub[1].x + sub[2].x) / 2;
  assert.ok(Math.abs(mid - plan.centerX) <= 1, "centred over the slime");
  const cap = menu.captionPosition(plan);
  assert.ok(cap.y < plan.centerY && cap.y > plan.centerY - plan.radius, "caption sits inside the arc");
});

test("night glow: the bubble cycles auto → on → off → auto", () => {
  assert.equal(night.nextNightMode("auto"), "on");
  assert.equal(night.nextNightMode("on"), "off");
  assert.equal(night.nextNightMode("off"), "auto");
  assert.equal(night.nightGlowOn("on", false, false), true);
  assert.equal(night.nightGlowOn("off", true, true), false);
  assert.equal(night.nightGlowOn("auto", true, true), true);
  assert.equal(night.nightGlowOn("auto", false, true), false);
  assert.equal(night.nightGlowOn("auto", true, false), false);
});

test("share code: every look survives a round trip", () => {
  for (const flavor of ["classic-green", "cyber-aqua", "berry-pink"]) {
    for (const accessory of ["none", "sprout", "crown", "headphones", "shades", "wizard"]) {
      const look = { version: 1, flavor, accessory, translucency: 0.63, bubbleDensity: 11 };
      const code = dna.encodeDna(look);
      assert.match(code, /^SLIME-[A-Z]{2}-\d{4}$/);
      assert.deepEqual(dna.decodeDna(code), look);
    }
  }
  assert.equal(dna.encodeDna({ version: 1, flavor: "classic-green", accessory: "crown", translucency: 0.72, bubbleDensity: 9 }), "SLIME-GC-7209");
  assert.deepEqual(dna.decodeDna("  slime-pw-9914 "), { version: 1, flavor: "berry-pink", accessory: "wizard", translucency: 0.9, bubbleDensity: 14 });
});

test("share code: old JSON still works, junk is refused, values are clamped", () => {
  const json = JSON.stringify({ version: 1, flavor: "cyber-aqua", accessory: "shades", translucency: 2, bubbleDensity: 99 });
  assert.deepEqual(dna.decodeDna(json), { version: 1, flavor: "cyber-aqua", accessory: "shades", translucency: 0.9, bubbleDensity: 14 });
  for (const bad of ["", "hello", "SLIME-ZZ-7209", "SLIME-GC-72", "{}", "[1,2]", '{"flavor":"rainbow"}']) assert.equal(dna.decodeDna(bad), null, bad);
});

test("connect: Slime Lab only passes options the desktop app allows", () => {
  const allow = [...read("src-tauri/src/lib.rs").match(/const INSTALLER_ARGS[^=]*=\s*&\[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const agent of connect.AGENT_IDS) {
    const all = connect.AGENT_FEATURES[agent];
    for (const args of [connect.connectArgs(agent, all, true), connect.removeArgs(agent), connect.removeArgs(agent, all), connect.statusArgs(agent)]) {
      for (const a of args) assert.ok(allow.includes(a), `${a} is not in INSTALLER_ARGS`);
      assert.ok(args.includes("--json"), "the app reads JSON");
    }
  }
  assert.deepEqual(connect.connectArgs("cursor", ["events", "mcp"]), ["--agent", "cursor", "--mcp", "--write", "--json"], "features an agent cannot take are dropped");
  assert.deepEqual(connect.connectArgs("codex", ["lazy"], true), ["--agent", "codex", "--lazy", "--block", "--write", "--json"]);
  assert.deepEqual(connect.connectArgs("gemini", ["lazy"], true), ["--agent", "gemini", "--write", "--json"]);
});

test("connect: installer replies, levels and the Node.js rule", () => {
  assert.deepEqual(connect.parseInstallerReply('noise\n{"ok":true,"file":"x"}\n'), { ok: true, file: "x" });
  assert.deepEqual(connect.parseInstallerReply("", "Error: boom"), { ok: false, error: "Error: boom" });
  assert.equal(connect.parseInstallerReply("not json").ok, false);
  const s = connect.toStatus("codex", { ok: true, events: true, guard: true, lazy: false, stale: ["/a", 3] });
  assert.equal(connect.connectionLevel(s), "partial");
  assert.deepEqual(s.stale, ["/a"]);
  assert.equal(connect.connectionLevel({ ...s, lazy: true }), "full");
  assert.equal(connect.connectionLevel(connect.emptyStatus("cursor")), "none");
  assert.equal(connect.needsNode("claude", "events"), false, "Claude Code reactions use curl hooks");
  assert.equal(connect.needsNode("codex", "events"), true);
  const test = JSON.parse(connect.testEventBody("codex", "hi"));
  assert.equal(test.hook_event_name, "Notification");
  assert.notEqual(test.notification_type, "permission_prompt", "a test must not ask for approval");
});

test("Slime Lab: every text key exists in all three languages", () => {
  const en = lab.getLabStrings("en");
  for (const loc of ["zh", "ja"]) {
    const other = lab.getLabStrings(loc);
    assert.deepEqual(Object.keys(other).sort(), Object.keys(en).sort(), loc);
    for (const [k, v] of Object.entries(other)) assert.ok(v.trim(), `${loc}.${k} is empty`);
  }
  for (const k of Object.keys(en)) {
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(holes(lab.getLabStrings("zh")[k]), holes(en[k]), `zh.${k} placeholders`);
    assert.equal(holes(lab.getLabStrings("ja")[k]), holes(en[k]), `ja.${k} placeholders`);
  }
  const html = read("settings.html");
  for (const m of html.matchAll(/data-t="([^"]+)"/g)) assert.ok(m[1] in en, `settings.html uses unknown text key ${m[1]}`);
  const tsSrc = read("src/settings.ts");
  for (const m of tsSrc.matchAll(/t\[`(\w+)\.\$\{/g)) {
    const keys = Object.keys(en).filter((k) => k.startsWith(`${m[1]}.`));
    assert.ok(keys.length, `no ${m[1]}.* keys`);
  }
  for (const agent of connect.AGENT_IDS) assert.ok(`next.${agent}` in en);
  for (const f of ["events", "guard", "lazy", "block", "mcp"]) assert.ok(`feat.${f}` in en && `featHint.${f}` in en);
});

test("Slime Lab: the page has every element the script looks up", () => {
  const html = read("settings.html");
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const tsSrc = read("src/settings.ts");
  for (const m of tsSrc.matchAll(/byId(?:<[^>]+>)?\("([^"]+)"\)/g)) assert.ok(ids.has(m[1]), `settings.html has no #${m[1]}`);
  for (const tab of ["look", "connect", "habits", "ai"]) assert.ok(ids.has(`panel-${tab}`) && ids.has(`tab-${tab}`));
  for (const name of ["flavor", "accessory", "scale", "ambient", "provider"]) assert.match(html, new RegExp(`name="${name}"`));
  // Tray "Connect Agents..." and the 🔌 bubble open this tab.
  assert.match(read("src-tauri/src/lib.rs"), /slimepulse:\/\/lab-tab/);
  assert.match(tsSrc, /listenAppEvent<[^>]*>\("slimepulse:\/\/lab-tab"/);
});

test("installed app: the installer and every script it runs or imports are bundled", () => {
  const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const bundled = new Set(Object.values(conf.bundle.resources));
  const need = new Set(["hooks/install.mjs", "mcp-server/index.mjs"]);
  for (const f of fs.readdirSync(path.join(ROOT, "hooks"))) {
    if (!f.endsWith(".mjs")) continue;
    for (const m of read(`hooks/${f}`).matchAll(/from '\.\/([\w-]+\.mjs)'/g)) need.add(`hooks/${m[1]}`);
  }
  for (const m of read("hooks/agents.mjs").matchAll(/'([\w-]+\.mjs)'/g)) need.add(`hooks/${m[1]}`);
  for (const script of ["guard-dangerous-command.mjs", "relay-event.mjs", "lazy-check.mjs"]) need.add(`hooks/${script}`);
  for (const f of need) assert.ok(bundled.has(f), `${f} is not in bundle.resources`);
  assert.ok(conf.app.windows.find((w) => w.label === "settings").title.includes("Slime Lab"));
});

fs.rmSync(out, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} Slime Lab checks passed.`);
if (failed) process.exit(1);
