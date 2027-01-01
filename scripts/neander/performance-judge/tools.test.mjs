// ============================================================
//  세 프로그램의 답과 남은 한도 읽기 · 심사한 대화 지우기의 시험 (AI 는 부르지 않는다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readAgy, readAgyLimit, readClaude, readClaudeLimit, readCodex, readCodexLimit, stopBy } from "./tools.mjs";

const WIN = process.platform === "win32";
const lines = (/** @type {object[]} */ ...rows) => rows.map((r) => JSON.stringify(r)).join("\n");
const why = (/** @type {() => unknown} */ f) => { try { f(); } catch (e) { return /** @type {any} */ (e).why; } return "답함"; };
const told = (/** @type {() => unknown} */ f) => { try { f(); } catch (e) { return /** @type {any} */ (e).message; } return "답함"; };

test("클로드 — 답과 모델과 남은 한도를 읽는다", () => {
  const limit = (/** @type {object} */ more) => ({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { five_hour: { utilization: 0.4, resetsAt: 100 }, seven_day: { utilization: 0.98, resetsAt: 900 } }, ...more } });
  const init = { type: "system", subtype: "init", model: "claude-x" };
  const said = readClaude(lines(init, limit({}), { type: "result", structured_output: { a: 1 } }));
  assert.deepEqual(said, { json: { a: 1 }, model: "claude-x", limit: { used: 0.98, until: 900_000 } });
  assert.equal(stopBy(said.limit), "full", "가장 많이 찬 것으로 본다");
  assert.equal(why(() => readClaude(lines(limit({ isUsingOverage: true, resetsAt: 5 }), { type: "result", structured_output: { a: 1 } }))), "pay", "추가 요금이 붙는 상태면 답이 와도 멈춘다");
  assert.equal(why(() => readClaude(lines(limit({ status: "rejected" }), { type: "result", is_error: true, result: "stopped" }))), "full");
  assert.equal(why(() => readClaude(lines({ type: "result", is_error: true, result: "OAuth token has expired" }))), "login");
  assert.equal(why(() => readClaude("", "panic")), "bad");
  assert.equal(told(() => readClaude(lines(limit({}), { type: "result", result: "성과 3번은 좋다" }))), "정해진 모양이 아닌 답 (9자)", "AI 가 쓴 글은 기록에 남기지 않는다");
  const after = (/** @type {object} */ more) => readClaude(lines(limit(more), { type: "result", structured_output: { a: 1 } })).limit;
  assert.deepEqual([stopBy(after({ overageStatus: "rejected" })), stopBy(after({ overageStatus: "allowed" }))], ["full", "pay"], "추가 사용이 켜진 계정인지 안다");
  assert.equal(after({ rateLimitType: "seven_day_sonnet", utilization: 0.99, resetsAt: 1_000 })?.used, 0.99, "모델 하나에만 걸린 주간 한도도 본다");
  assert.deepEqual([after({ unifiedWindows: undefined }), after({ unifiedWindows: { five_hour: {} } })], [undefined, undefined], "얼마나 썼는지 적히지 않았으면 0% 가 아니라 모르는 것이다");
  assert.equal(stopBy(after({ unifiedWindows: undefined, overageStatus: "allowed" })), "pay", "그래도 추가 사용이 켜진 것은 안다");
});
test("클로드 — 부르기 전에 남은 한도와 추가 사용이 켜졌는지 읽는다", () => {
  const row = (/** @type {number} */ percent, /** @type {string} */ day, /** @type {string | undefined} */ model) => ({ kind: "x", percent, percent_precise: percent - 0.4, resets_at: `${day}T00:00:00Z`, scope: model ? { model: { display_name: model } } : null });
  const usage = (/** @type {object[]} */ limits, on = false) => ({ rate_limits_available: true, rate_limits: { limits, extra_usage: { is_enabled: on } } });
  assert.deepEqual(readClaudeLimit(usage([row(9, "2027-01-01"), row(23, "2027-01-05")])), { used: 0.226 });
  assert.deepEqual(readClaudeLimit(usage([row(9, "2027-01-01"), row(98, "2027-01-05")])), { used: 0.976, until: Date.UTC(2027, 0, 5) });
  assert.equal(readClaudeLimit(usage([row(9, "2027-01-01"), row(100, "2027-01-05", "Fable")])).used, 0.086, "심사에 쓰지 않는 모델의 한도는 보지 않는다");
  assert.equal(stopBy(readClaudeLimit(usage([row(9, "2027-01-01"), row(100, "2027-01-05", "Sonnet")]))), "full");
  assert.equal(stopBy(readClaudeLimit(usage([row(9, "2027-01-01")], true))), "pay", "추가 사용이 켜져 있으면 한도가 남아도 부르지 않는다");
  // 너무 자주 물으면 칸이 비어서 온다. 비었다고 한도가 남은 것으로 보지 않는다
  for (const blank of [{ rate_limits_available: false }, usage([]), { rate_limits: { limits: null } }, undefined]) assert.equal(why(() => readClaudeLimit(blank)), "bad");
});
test("코덱스 — 답이 정해진 모양이 아니면 답하지 못한 것이다", () => {
  const text = (/** @type {string} */ t) => ({ type: "item.completed", item: { type: "agent_message", text: t } });
  assert.deepEqual(readCodex(lines(text("{\"a\":2}"), { type: "turn.completed" })).json, { a: 2 });
  assert.equal(why(() => readCodex(lines(text("{\"a\":"), { type: "turn.completed" }))), "bad");
  assert.equal(why(() => readCodex(lines({ type: "turn.failed", error: { message: "You've hit your usage limit" } }))), "full");
  assert.equal(why(() => readCodex("", "401 Unauthorized")), "login");
  assert.deepEqual(readCodexLimit({ rateLimits: { primary: { usedPercent: 6, resetsAt: 50 }, secondary: { usedPercent: 98, resetsAt: 70 } } }), { used: 0.98, until: 70_000 });
  const plan = (/** @type {object} */ rateLimits, /** @type {object} */ more = {}) => stopBy(readCodexLimit({ rateLimits, ...more }));
  const primary = { usedPercent: 6, resetsAt: 50 };
  assert.equal(plan({ primary }), undefined);
  assert.deepEqual([plan({ primary, rateLimitReachedType: "x" }), plan({ primary, spendControlReached: true }), plan({ primary }, { ordinaryUsageAllowed: false })], ["full", "full", "full"], "막힌 표시가 있으면 비율이 낮아도 찬 것이다");
  assert.deepEqual([plan({ primary, planType: "self_serve_business_usage_based" }), plan({ credits: { hasCredits: true } })], ["pay", "pay"], "쓴 만큼 돈이 나가는 요금제는 부르지 않는다");
  assert.equal(plan({ primary, planType: "pro", credits: { hasCredits: true } }), undefined, "사 둔 크레딧은 한도를 다 쓴 뒤에야 나가므로, 그 앞에서 멈추면 된다");
  const near = { primary: { usedPercent: 92, resetsAt: 50 }, planType: "pro" };
  assert.deepEqual([plan(near), plan({ ...near, credits: { hasCredits: false } }), plan({ ...near, credits: { hasCredits: true } })], [undefined, undefined, "full"], "크레딧이 있으면 심사 한 번이 남은 한도를 넘겨 크레딧까지 쓸 수 있어 일찍 멈춘다");
  assert.equal(readCodexLimit({ rateLimits: { ...near, credits: { hasCredits: true } } }).until, 50_000);
  assert.equal(why(() => readCodexLimit({ rateLimits: {} })), "bad", "모르면 남은 것으로 보지 않는다");
});
test("안티그래비티 — 답과 남은 한도를 읽는다", () => {
  const init = { event: "init", conversation_id: "c1", init: { model: "gemini-x" } };
  assert.deepEqual(readAgy(lines(init, { event: "result", result: { status: "SUCCESS", structured_output: "```json\n{\"a\":3}\n```" } })), { json: { a: 3 }, model: "gemini-x" });
  assert.equal(why(() => readAgy(lines(init, { event: "result", result: { status: "ERROR", error: "RESOURCE_EXHAUSTED: quota" } }))), "full");
  assert.equal(told(() => readAgy(lines(init, { event: "result", result: { status: "SUCCESS", response: "성과 3번은 좋다" } }))), "정해진 모양이 아닌 답 (9자)");
  assert.equal(told(() => readAgy(lines(init, { event: "result", result: { status: "ERROR", error: "끊김", response: "성과 3번은 좋다" } }))), "끊김");
  const usage = (/** @type {number} */ left) => ({ command: { data: { groups: [{ name: "Claude and GPT", buckets: [{ remaining_fraction: 0 }] }, { name: "Gemini models", buckets: [{ remaining_fraction: left, reset_time: "2027-01-01T00:00:00Z" }, { remaining_fraction: 0.9 }] }] } } });
  assert.equal(stopBy(readAgyLimit(usage(0.5))), undefined, "심사에 쓰는 모델의 한도만 본다");
  assert.deepEqual(readAgyLimit(usage(0.02)), { used: 0.98, until: Date.UTC(2027, 0, 1) });
  assert.equal(readAgyLimit(usage(0.05)).until, undefined, "97% 아래면 아직 부른다");
  const gemini = (/** @type {object[]} */ ...buckets) => ({ command: { data: { groups: [{ name: "Gemini models", buckets }] } } });
  assert.equal(readAgyLimit(gemini({}, { remaining_fraction: 0.25 })).used, 0.75, "남은 양이 비어 온 칸은 건너뛴다");
  assert.equal(why(() => readAgyLimit(gemini({}))), "bad", "아는 칸이 하나도 없으면 남은 것으로 보지 않는다");
  assert.deepEqual([why(() => readAgyLimit(gemini())), why(() => readAgyLimit({ command: { data: { groups: [] } } }))], ["pay", "pay"], "구독의 한도가 없는 계정은 쓴 만큼 돈이 나갈 수 있어 부르지 않는다");
});
test("클로드 — 서버가 잠깐 붐벼 거절한 것을 한도가 찬 것으로 알지 않는다. 풀리는 때도 한도로 거절당했을 때만 믿는다", () => {
  const no = (/** @type {object} */ info, /** @type {string} */ result) => { try { readClaude(lines({ type: "rate_limit_event", rate_limit_info: { resetsAt: 900, ...info } }, { type: "result", is_error: true, result })); } catch (e) { return [/** @type {any} */ (e).why, /** @type {any} */ (e).until]; } return []; };
  assert.deepEqual(no({ status: "allowed" }, "API Error: Server is temporarily limiting requests (not your usage limit)"), ["bad", undefined]);
  assert.deepEqual(no({ status: "allowed" }, "You've hit your usage limit"), ["full", undefined], "거절당한 표시가 없으면 함께 온 때는 며칠 뒤일 수 있다");
  assert.deepEqual(no({ status: "rejected" }, "stopped"), ["full", 900_000]);
});
test("클로드 코드는 데스크톱 앱이 받아 둔 것도 찾는다 — 윈도 스토어에서 깐 앱 · 맥의 앱 꾸러미 · 여럿이면 가장 새것", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "judge-find-"));
  try {
    const at = (/** @type {string[]} */ ...p) => { const f = path.join(home, ...p); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, ""); return f; };
    const exe = WIN ? "claude.exe" : "claude";
    const find = () => spawnSync(process.execPath, ["--input-type=module", "-e", `console.log((await import(${JSON.stringify(new URL("./tools.mjs", import.meta.url).href)})).claudeExe() ?? "없음")`], { env: { SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, "Local"), APPDATA: path.join(home, "Roaming"), PATH: "" }, encoding: "utf8" }).stdout.trim();
    assert.equal(find(), "없음");
    const apps = process.platform === "darwin" ? ["Library", "Application Support"] : ["Roaming"];
    const old = at(...apps, "Claude", "claude-code", "2.1.299", exe);
    assert.equal(find(), old);
    const pack = at(...apps, "Claude", "claude-code", "2.1.300", "claude.app", "Contents", "MacOS", exe);
    assert.equal(find(), pack);
    if (!WIN) return;
    at("Local", "Packages", "Other_1", "LocalCache", "Roaming", "Claude", "claude-code", "9.9.9", exe);
    const store = at("Local", "Packages", "Claude_abc123", "LocalCache", "Roaming", "Claude", "claude-code", "2.1.301", exe);
    assert.equal(find(), store, "다른 앱의 폴더는 보지 않는다");
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
test("안티그래비티 — 적어 둔 심사 대화만 지우고 주인의 대화는 그대로 둔다", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "judge-test-"));
  try {
    // 방금 답한 것 · 같은 폴더를 쓰는 다른 심사기가 답하고 있는 것 · 주인의 것
    const [mine, next, his] = ["11111111-1111-4111-8111-111111111111", "33333333-3333-4333-8333-333333333333", "22222222-2222-4222-8222-222222222222"];
    const base = path.join(home, "base");
    const at = (/** @type {string[]} */ ...p) => path.join(home, ".gemini", "antigravity-cli", ...p);
    for (const id of [mine, next, his]) {
      mkdirSync(at("brain", id, "logs"), { recursive: true });
      mkdirSync(at("conversations"), { recursive: true });
      for (const f of [at("brain", id, "logs", "t.jsonl"), at("conversations", `${id}.db`), at("conversations", `${id}.db-wal`)]) writeFileSync(f, "글");
    }
    mkdirSync(base);
    writeFileSync(path.join(base, "agy-talks.txt"), `${mine}\n${next}\n../../${his}\n`);
    // 이 PC 의 프로그램을 찾지 못하게 하고 돌린다
    const env = { SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home, NEANDER_JUDGE_HOME: base, PATH: "" };
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const t = await import(${JSON.stringify(new URL("./tools.mjs", import.meta.url).href)}); const { existsSync } = await import("node:fs"); await t.forget([${JSON.stringify(mine)}]); console.log(existsSync(${JSON.stringify(at("brain", mine))}), existsSync(${JSON.stringify(at("brain", next))})); await t.forget();`], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "false true", "답하고 나서는 제 것만 지운다");
    assert.deepEqual([mine, next].flatMap((id) => [at("brain", id), at("conversations", `${id}.db`), at("conversations", `${id}.db-wal`)]).filter((f) => existsSync(f)), []);
    assert.deepEqual([at("brain", his, "logs", "t.jsonl"), at("conversations", `${his}.db`)].map((f) => existsSync(f)), [true, true]);
    assert.equal(readFileSync(path.join(base, "agy-talks.txt"), "utf8"), "", "지운 것은 잊는다");
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
