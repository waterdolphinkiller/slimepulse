/**
 * Slime care nudges (src/core/careNudges.ts): when the slime speaks up about sitting, water, the
 * agent, late nights, meals, Fridays and fast typing, and that every language has its own lines.
 * Hours of desk time are simulated with a fake clock.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-care-"));
for (const file of fs.readdirSync(path.join(ROOT, "src/core"))) {
  if (!file.endsWith(".ts")) continue;
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "src/core", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, rewriteRelativeImportExtensions: true },
  }).outputText;
  fs.writeFileSync(path.join(out, file.replace(/\.ts$/, ".js")), js);
}
const care = await import(pathToFileURL(path.join(out, "careNudges.js")).href);
const { CareCoach, CARE_LINES, CARE_KINDS, CARE_PLACEHOLDERS, CARE_TIMING, CARE_WATER_HINT, carePool, fillCare, agentDisplayName } = care;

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

const MIN = 60_000;
const LOCALES = ["en", "zh", "ja"];
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
// 2026-12-02 is a Wednesday, 2026-12-04 a Friday.
const WED_9AM = at(2026, 12, 2, 9);
const opts = (o = {}) => ({ style: "sassy", sitMinutes: 45, waterMinutes: 60, ...o });
const fixedRng = () => 0.42;

/**
 * Runs `minutes` of desk time from `start`: an input every `every` ms (a key tap unless
 * `mouseOnly`), a tick every 10 s. Returns the nudges with the minute they came at.
 */
function run(coach, start, minutes, { every = 30_000, mouseOnly = false, locale = "en", quiet = () => false, from = 0 } = {}) {
  const said = [];
  for (let t = from * MIN; t <= (from + minutes) * MIN; t += 10_000) {
    const now = start + t;
    if (t % every === 0) coach.recordInput(now, !mouseOnly);
    const n = coach.tick({ now, locale, quiet: quiet(t / MIN) });
    if (n) said.push({ ...n, min: Math.round((t / MIN) * 10) / 10 });
  }
  return said;
}

test("lines: every language has warm and cheeky lines for every nudge, with only the right placeholders", () => {
  for (const loc of LOCALES) {
    for (const kind of CARE_KINDS) {
      const pools = CARE_LINES[loc][kind];
      assert.ok(pools, `${loc}.${kind} missing`);
      assert.ok(pools.gentle.length >= 2 && pools.sassy.length >= 2, `${loc}.${kind} needs 2+ lines per style`);
      for (const line of [...pools.gentle, ...pools.sassy]) {
        const used = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
        for (const u of used) assert.ok(CARE_PLACEHOLDERS[kind].includes(u), `${loc}.${kind}: {${u}} not allowed in "${line}"`);
      }
      assert.equal(new Set([...pools.gentle, ...pools.sassy]).size, pools.gentle.length + pools.sassy.length, `${loc}.${kind} repeats a line`);
    }
    // Lines that report a number must show it.
    for (const kind of ["drank"]) for (const line of [...CARE_LINES[loc][kind].gentle, ...CARE_LINES[loc][kind].sassy]) assert.ok(line.includes("{n}"), `${loc}.drank "${line}" lacks {n}`);
    assert.ok(CARE_WATER_HINT[loc], `${loc} water hint`);
  }
});

test("lines: Chinese and English are written separately, not translated word for word", () => {
  // Same structure, different jokes: no Chinese line contains an English line and the pools differ in size somewhere.
  let differentShape = false;
  for (const kind of CARE_KINDS) {
    for (const style of ["gentle", "sassy"]) {
      if (CARE_LINES.zh[kind][style].length !== CARE_LINES.en[kind][style].length) differentShape = true;
    }
  }
  const zhAll = CARE_KINDS.flatMap((k) => [...CARE_LINES.zh[k].gentle, ...CARE_LINES.zh[k].sassy]).join("\n");
  assert.ok(/多喝热水|摸鱼|包浆|干饭|修仙/.test(zhAll), "Chinese pool keeps its own jokes");
  const enAll = CARE_KINDS.flatMap((k) => [...CARE_LINES.en[k].gentle, ...CARE_LINES.en[k].sassy]).join("\n");
  assert.ok(/touch grass|Hydrate or diedrate|git commit/i.test(enAll), "English pool keeps its own jokes");
  assert.ok(differentShape, "pools are not one-to-one copies");
});

test("lines: short enough for the speech bubble at the default size", () => {
  const limit = { en: 64, zh: 26, ja: 26 };
  const values = { mins: 105, n: 12, agent: "Claude" };
  for (const loc of LOCALES) {
    for (const kind of CARE_KINDS) {
      for (const line of [...CARE_LINES[loc][kind].gentle, ...CARE_LINES[loc][kind].sassy]) {
        const shown = [...fillCare(line, values)].length;
        assert.ok(shown <= limit[loc], `${loc}.${kind} is ${shown} chars (max ${limit[loc]}): "${line}"`);
      }
    }
  }
});

test("sitting: first nudge at the set time, cheekier every 30 minutes, water in between, 8+ minutes apart", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  const said = run(coach, WED_9AM, 140);
  assert.deepEqual(said.map((s) => `${s.kind}@${s.min}`), ["sit1@45", "water@60", "sit2@75", "sit3@105", "water@120", "sit3@135"]);
  const sit1 = carePool("en", "sit1", "sassy").map((l) => fillCare(l, { mins: 45 }));
  assert.ok(sit1.includes(said[0].text), `a sit1 line with 45 minutes: ${said[0].text}`);
  for (let i = 1; i < said.length; i++) assert.ok(said[i].min - said[i - 1].min >= 8, "8 minutes between nudges");
});

test("spacing: a nudge that falls due right after another waits the full 8 minutes", () => {
  const coach = new CareCoach(opts({ sitMinutes: 45, waterMinutes: 46 }), {}, fixedRng);
  const said = run(coach, WED_9AM, 60);
  assert.deepEqual(said.map((s) => `${s.kind}@${s.min}`), ["sit1@45", "water@53"]);
});

test("sitting: cursor moves count as being at the desk too (reading, reviewing)", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  const said = run(coach, WED_9AM, 50, { mouseOnly: true });
  assert.deepEqual(said.map((s) => s.kind), ["sit1"]);
});

test("breaks: 5 minutes away resets the clock, and a real break after a nudge earns a welcome back", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  run(coach, WED_9AM, 46); // sit1 at 45
  // Away 6 minutes, then back.
  const back = WED_9AM + 52 * MIN;
  coach.recordInput(back, true);
  assert.equal(coach.tick({ now: back + 1000, locale: "en", quiet: false }), null, "welcome waits a moment");
  const hi = coach.tick({ now: back + 5000, locale: "en", quiet: false });
  assert.equal(hi?.kind, "welcomeBack");
  // The sitting clock restarted: nothing for the next 44 minutes except water is not due either (break restarts it).
  const later = run(coach, back, 44, { from: 0 });
  assert.deepEqual(later.map((s) => s.kind), []);
  assert.equal(coach.activeMinutes(back + 44 * MIN), 44);
});

test("breaks: a short session without nagging gets no welcome back", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  run(coach, WED_9AM, 10);
  const back = WED_9AM + 17 * MIN;
  coach.recordInput(back, true);
  assert.equal(coach.tick({ now: back + 5000, locale: "en", quiet: false }), null);
});

test("water: tapping the water bubble counts cups for today, and a new day starts from zero", () => {
  const coach = new CareCoach(opts({ sitMinutes: 180, waterMinutes: 30 }), {}, fixedRng);
  const said = run(coach, WED_9AM, 31);
  assert.equal(said.at(-1).kind, "water");
  const t = WED_9AM + 31 * MIN;
  assert.ok(coach.waterTapOpen(t), "the bubble takes a tap");
  assert.ok(!coach.waterTapOpen(t + CARE_TIMING.waterTapMs + MIN), "only for a few minutes");
  const one = coach.drink(t, "zh");
  assert.equal(one.kind, "drank");
  assert.ok(one.text.includes("1"), one.text);
  assert.ok(!coach.waterTapOpen(t), "one tap, one cup");
  assert.equal(coach.drink(t + 1000, "en").text.includes("2"), true);
  assert.equal(coach.cupsToday(new Date(t)), 2);
  const restored = new CareCoach(opts(), coach.saved(), fixedRng);
  assert.equal(restored.cupsToday(new Date(t)), 2, "survives a restart");
  const tomorrow = at(2026, 12, 3, 9);
  assert.equal(restored.cupsToday(new Date(tomorrow)), 0);
  assert.ok(restored.drink(tomorrow, "en").text.includes("1"));
});

test("agent break: a long agent run while you only watch → go take a break, and it calls you back when done", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  run(coach, WED_9AM, 20); // at the desk 20 minutes, typing
  const t0 = WED_9AM + 20 * MIN;
  let nudge = null;
  for (let s = 0; s <= 150; s += 5) {
    const now = t0 + s * 1000;
    if (s % 10 === 0) coach.agentEvent(s % 20 === 0 ? "AI_WORKING" : "AI_THINKING", "claude-code", { now, locale: "zh" });
    coach.recordInput(now, false); // the cursor wanders, no typing
    nudge = coach.tick({ now, locale: "zh", quiet: false }) ?? nudge;
    if (nudge) break;
  }
  assert.equal(nudge?.kind, "agentBreak");
  const pool = carePool("zh", "agentBreak", "sassy").map((l) => fillCare(l, { agent: "Claude" }));
  assert.ok(pool.includes(nudge.text), nudge.text);
  const back = coach.agentEvent("TASK_DONE", "claude-code", { now: t0 + 6 * MIN, locale: "zh" });
  assert.equal(back?.kind, "agentBack");
  assert.ok(back.text.includes("Claude"), back.text);
  assert.equal(coach.agentEvent("TASK_DONE", "claude-code", { now: t0 + 7 * MIN, locale: "zh" }), null, "calls back once");
});

test("agent break: not while you are typing along, and not when the agent went silent", () => {
  const typing = new CareCoach(opts(), {}, fixedRng);
  run(typing, WED_9AM, 20);
  const t0 = WED_9AM + 20 * MIN;
  for (let s = 0; s <= 300; s += 5) {
    const now = t0 + s * 1000;
    if (s % 10 === 0) typing.agentEvent("AI_THINKING", "codex", { now, locale: "en" });
    typing.recordInput(now, true);
    assert.equal(typing.tick({ now, locale: "en", quiet: false })?.kind ?? null, null);
  }
  const silent = new CareCoach(opts(), {}, fixedRng);
  run(silent, WED_9AM, 20);
  silent.agentEvent("AI_THINKING", "codex", { now: t0, locale: "en" });
  for (let s = 0; s <= 300; s += 5) {
    const now = t0 + s * 1000;
    silent.recordInput(now, false);
    const n = silent.tick({ now, locale: "en", quiet: false });
    assert.notEqual(n?.kind, "agentBreak", `fired at ${s}s with no agent events since 0s`);
  }
});

test("late night: after 23:00 once you have settled in, then every 45 minutes; never in the morning", () => {
  const coach = new CareCoach(opts({ sitMinutes: 180, waterMinutes: 240 }), {}, fixedRng);
  const said = run(coach, at(2026, 12, 2, 23, 0), 100);
  assert.deepEqual(said.map((s) => `${s.kind}@${s.min}`), ["lateNight@10", "lateNight@55", "lateNight@100"]);
  const morning = new CareCoach(opts({ sitMinutes: 180, waterMinutes: 240 }), {}, fixedRng);
  assert.deepEqual(run(morning, WED_9AM, 100), []);
});

test("meals and Friday: once per lunch, dinner and Friday evening", () => {
  const coach = new CareCoach(opts({ sitMinutes: 600, waterMinutes: 600 }), {}, fixedRng);
  const lunch = run(coach, at(2026, 12, 2, 12, 0), 110);
  assert.deepEqual(lunch.map((s) => s.kind), ["meal"]);
  const fri = new CareCoach(opts({ sitMinutes: 600, waterMinutes: 600 }), {}, fixedRng);
  const evening = run(fri, at(2026, 12, 4, 18, 0), 90);
  assert.deepEqual(evening.map((s) => `${s.kind}@${s.min}`), ["meal@10", "friday@18"]);
  const wed = new CareCoach(opts({ sitMinutes: 600, waterMinutes: 600 }), {}, fixedRng);
  assert.deepEqual(run(wed, at(2026, 12, 2, 20, 30), 60), [], "no Friday line on a Wednesday");
});

test("fast typing: 70 taps in 8 seconds → one frenzy line, then quiet for 30 minutes", () => {
  const coach = new CareCoach(opts({ sitMinutes: 600, waterMinutes: 600 }), {}, fixedRng);
  run(coach, WED_9AM, 11);
  let t = WED_9AM + 11 * MIN;
  const burst = () => {
    for (let i = 0; i < 75; i++) coach.recordInput(t + i * 100, true);
    t += 7600;
    return coach.tick({ now: t, locale: "en", quiet: false });
  };
  // Normal typing in between (a key every 30 s), so it is one long session, not a break.
  const steady = (minutes) => {
    for (const end = t + minutes * MIN; t < end; t += 30_000) {
      coach.recordInput(t, true);
      assert.equal(coach.tick({ now: t, locale: "en", quiet: false }), null, "steady typing says nothing");
    }
  };
  assert.equal(burst()?.kind, "frenzy");
  steady(9);
  assert.equal(burst(), null, "cooldown");
  steady(25);
  assert.equal(burst()?.kind, "frenzy");
});

test("quiet: a meeting, an approval or another bubble holds nudges back until it clears", () => {
  const coach = new CareCoach(opts(), {}, fixedRng);
  const said = run(coach, WED_9AM, 60, { quiet: (m) => m >= 40 && m < 52 });
  assert.equal(said[0].kind, "sit1");
  assert.ok(said[0].min >= 52, `held until 52, came at ${said[0].min}`);
});

test("styles: Off says nothing, Gentle only warm lines, Sassy only cheeky ones; no line twice in a row", () => {
  const off = new CareCoach(opts({ style: "off" }), {}, fixedRng);
  assert.deepEqual(run(off, WED_9AM, 140), []);
  for (const style of ["gentle", "sassy"]) {
    const coach = new CareCoach(opts({ style }), {}, Math.random);
    for (const s of run(coach, WED_9AM, 200, { locale: "zh" })) {
      const pool = carePool("zh", s.kind, style).map((l) => fillCare(l, { mins: Math.floor(s.min), n: 0, agent: "AI" }));
      assert.ok(pool.some((p) => p.replace(/\d+/g, "#") === s.text.replace(/\d+/g, "#")), `${style}: "${s.text}" not in its pool`);
    }
  }
  const coach = new CareCoach(opts(), {}, Math.random);
  let last = "";
  for (let i = 0; i < 40; i++) {
    const line = coach.sample("water", "en");
    assert.notEqual(line, last, "repeated a line back to back");
    last = line;
  }
});

test("agent names: known agents by name, anything else is just AI", () => {
  assert.equal(agentDisplayName("claude-code"), "Claude");
  assert.equal(agentDisplayName("codex"), "Codex");
  assert.equal(agentDisplayName("gemini-cli"), "Gemini");
  assert.equal(agentDisplayName("cursor"), "Cursor");
  assert.equal(agentDisplayName(undefined), "AI");
  assert.equal(agentDisplayName("mystery-bot"), "AI");
});

const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} slime care checks passed.`);
fs.rmSync(out, { recursive: true, force: true });
if (failed) process.exit(1);
