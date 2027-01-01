// ============================================================
//  심사기의 시험 — 서버와 주고받기 · 부르지 않을 때와 쉬는 때 (AI 도 서버도 부르지 않는다)
//  npm run performance:test
// ============================================================
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stopBy } from "./tools.mjs";
import * as judge from "./worker.mjs";

const { VERSION } = judge;
/** @type {ReturnType<typeof judge.serve>[]} */
const up = [];
/** @type {typeof judge.serve} */
const serve = (o) => { const s = judge.serve(o); up.push(s); return s; };
// 시험이 도중에 틀려도 심사기가 남아 돌지 않게
afterEach(() => Promise.all(up.splice(0).map((s) => s.stop())));
const PACE = { busy: 4, quiet: 8, warm: 20, tell: 15, slept: 3_000, limit: { claude: 1_000, codex: 1_000, agy: 1_000 }, again: 40, retry: 10, stale: { claude: 500, codex: 500, agy: 500 }, trust: 400, sick: 60, rest: 30, soon: 10, off: 30 };
const rest = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
async function until(/** @type {() => unknown} */ f, what = "기다리던 일", ms = 3_000) {
  for (const end = Date.now() + ms; Date.now() < end; await rest(3)) if (f()) return;
  assert.fail(`${what}이 일어나지 않았습니다`);
}
const paper = { model: "model-1", effort: "low", kind: "judge", user: "글", system: "지시문", schema: {}, ms: 5_000 };
/** 가짜 서버 하나 — 물음과 심사를 넣어 두면 건네고, 받은 것을 모두 적는다 */
function desk() {
  const d = {
    rev: 1, knock: 1, /** @type {any[]} */ asks: [], /** @type {any[]} */ start: [], /** @type {string | undefined} */ audit: undefined, /** @type {any[]} */ visits: [], /** @type {any[]} */ answers: [], /** @type {any[]} */ runs: [],
    /** @type {((body: any) => any) | undefined} */ over: undefined, /** @type {(job: any) => Promise<any>} */ run: async () => ({ ok: true, points: 1 }),
  };
  const post = async (/** @type {any} */ body) => {
    const got = d.over?.(body);
    if (got) return got;
    if (body.action === "pc.answer") { d.answers.push(body); return { ok: true }; }
    if (body.action !== "pc.visit") { d.runs.push(body); return d.run(body); }
    d.visits.push(body);
    const asks = body.knock === d.knock ? [] : d.asks.splice(0);
    const looks = body.free > 0 && body.rev !== d.rev;
    return { rev: d.rev, knock: d.knock, more: false, asks, start: looks ? d.start.slice(0, body.free) : [], ...(looks && !d.start.length && d.audit ? { audit: d.audit } : {}) };
  };
  return { d, post };
}
/** @param {Partial<{ callTool: any, readLimit: any, markOf: any }>} [more] */
const fake = (more = {}) => ({ callTool: async () => ({ json: { a: 1 }, model: "said" }), readLimit: async () => ({ used: 0.1 }), markOf: () => "m", stopBy, ...more });
/** 프로그램 하나만 다르게 — 나머지는 늘 멀쩡하다 @template T */
const only = (/** @type {string} */ tool, /** @type {() => T} */ f, /** @type {any} */ rest) => async (/** @type {string} */ t) => (t === tool ? f() : rest);
const halt = (/** @type {string} */ w, /** @type {number} */ ms = 0) => Object.assign(new Error("프로그램이 한 말"), { why: w, ...(ms ? { until: Date.now() + ms } : {}) });

test("심사기의 판이 서버와 같다", () => {
  const src = readFileSync(new URL("../../../lib/neander/performance/pcs.ts", import.meta.url), "utf8");
  assert.equal(Number(/PC_VERSION = (\d+)/.exec(src)?.[1]), VERSION);
});
test("물음을 받으면 답하고, 상태는 바뀌었거나 때가 됐을 때만 알린다", async () => {
  const { d, post } = desk();
  d.asks.push({ id: "q1", tool: "codex", ...paper });
  const s = serve({ post, tools: fake(), pace: { ...PACE, tell: 10_000 } });
  await until(() => d.answers.length, "답");
  assert.deepEqual([d.answers[0].id, d.answers[0].json, d.answers[0].model, "why" in d.answers[0]], ["q1", { a: 1 }, "said", false]);
  await until(() => d.visits.length > 6, "여러 번 들르기");
  await s.stop();
  assert.deepEqual(d.visits[0].tools, { claude: { ok: true }, codex: { ok: true }, agy: { ok: true } });
  assert.equal(d.visits.filter((v) => v.tools).length, 1, "그대로면 다시 알리지 않는다");
});
test("프로그램마다 셋까지만 한꺼번에 부르고, 빈자리를 알린다", async () => {
  const { d, post } = desk();
  let now = 0, most = 0;
  const s = serve({ post, pace: PACE, tools: fake({ callTool: async () => { most = Math.max(most, ++now); await rest(40); now--; return { json: {} }; } }) });
  await until(() => d.visits.length, "첫 들르기");
  d.asks.push(...[1, 2, 3].map((n) => ({ id: `q${n}`, tool: "claude", ...paper })));
  d.knock++;
  await until(() => d.visits.some((v) => v.room.claude === 0), "자리가 찼다는 알림");
  const busy = d.visits.find((v) => v.room.claude === 0);
  assert.deepEqual([busy.room.codex, busy.have.sort()], [3, ["q1", "q2", "q3"]]);
  await until(() => d.answers.length === 3, "세 답");
  await s.stop();
  assert.equal(most, 3);
});
test("한도가 차면 상태를 함께 적어 돌려주고, 풀리면 기다리던 것을 다시 본다", async () => {
  const { d, post } = desk();
  let full = true;
  const s = serve({ post, pace: PACE, tools: fake({ callTool: async () => { if (full) throw halt("full", 60); return { json: {} }; } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  const [a] = d.answers;
  assert.deepEqual([a.why, a.tools.claude.ok, a.tools.claude.why, a.v, "json" in a], ["full", false, "full", VERSION, false]);
  assert.ok(!JSON.stringify(a).includes("프로그램이 한 말"), "프로그램이 한 말은 서버로 보내지 않는다");
  full = false;
  const from = d.visits.length;
  await until(() => d.visits.slice(from).some((v) => v.tools?.claude.ok), "풀렸다는 알림");
  assert.ok(d.visits.slice(from).some((v) => v.tools?.claude.ok && v.rev === -1 && v.knock === -1), "번호가 그대로여도 처음부터 다시 본다");
  await s.stop();
});
test("부르고 나서 한도가 찬 것을 알면 다음부터 쉬고, 다른 계정으로 바뀌면 그 계정의 한도를 새로 읽는다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", used = 0.5;
  const s = serve({ post, pace: PACE, tools: fake({ markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"), readLimit: only("claude", () => ({ used: mark === "앞 계정" ? used : 0.1 }), { used: 0 }), callTool: async () => { used = 0.98; return { json: {}, limit: { used, until: Date.now() + 3_600_000 } }; } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "답");
  assert.deepEqual([s.state.claude.ok, "why" in d.answers[0]], [false, false], "이번 답은 그대로 쓰고, 다음부터 쉰다");
  await rest(100);
  assert.equal(s.state.claude.why, "full");
  mark = "새 계정";
  await until(() => s.state.claude.ok, "다시 부를 수 있다는 표시");
  await s.stop();
});
test("클로드가 로그인을 거절하면 한동안 쉰다 — 로그인 파일은 멀쩡해 보여, 그대로 두면 같은 심사를 쉬지 않고 다시 부른다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", calls = 0;
  const s = serve({ post, pace: { ...PACE, sick: 10_000 }, tools: fake({ markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"), callTool: async () => { calls++; throw halt("login"); } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  await rest(100);
  assert.deepEqual([s.state.claude.ok, s.state.claude.why, calls], [false, "login", 1]);
  mark = "새 계정";
  await until(() => s.state.claude.ok, "새로 로그인한 것");
  await s.stop();
});
test("부르는 사이 다른 계정으로 바뀌었으면 새 계정까지 쉬게 하지 않는다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정";
  const s = serve({ post, pace: { ...PACE, sick: 10_000 }, tools: fake({ markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"), callTool: async () => { mark = "새 계정"; throw halt("full", 9_000); } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  await until(() => s.state.claude.ok, "새 계정으로 다시 부르기", 500);
  await s.stop();
});
test("돈이 나갈 수 있는 계정은 한 번도 부르지 않는다. 끄거나 다른 계정으로 바뀌면 부른다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", pay = true, calls = 0;
  const s = serve({ post, pace: PACE, tools: fake({ markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"), readLimit: only("claude", () => ({ used: 0.2, ...(pay ? { pay } : {}) }), { used: 0 }), callTool: async () => { calls++; return { json: {} }; } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "부르지 않았다는 알림");
  assert.deepEqual([d.answers[0].why, d.answers[0].tools.claude, calls], ["pay", { ok: false, why: "pay" }, 0]);
  pay = false;
  await until(() => s.state.claude.ok, "추가 사용을 끈 것");
  // 물음을 건네받는 사이에 계정이 바뀌었다 — 새 계정의 한도를 읽기 전에는 부르지 않는다
  d.over = (body) => { if (body.action === "pc.visit" && d.asks.length) { mark = "새 계정"; pay = true; } };
  d.asks.push({ id: "q2", tool: "claude", ...paper });
  d.knock++;
  await until(() => d.answers.length === 2, "두 번째 알림");
  await s.stop();
  assert.deepEqual([d.answers[1].why, calls], ["pay", 0]);
});
test("부르다가 돈이 나갈 수 있다는 말을 들으면, 한도 읽기가 멀쩡하다고 해도 쉰다", async () => {
  const { d, post } = desk();
  let calls = 0;
  const s = serve({ post, pace: { ...PACE, again: 10, sick: 10_000 }, tools: fake({ callTool: async () => { calls++; return { json: {}, limit: { used: 0.2, pay: true } }; } }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.answers.length, "답");
  await rest(80);
  assert.equal(s.state.claude.why, "pay");
  d.asks.push({ id: "q2", tool: "claude", ...paper });
  d.knock++;
  await until(() => d.answers.length === 2, "두 번째 알림");
  await s.stop();
  assert.deepEqual([d.answers[1].why, calls], ["pay", 1]);
});
test("한도로 거절당했는데 남은 한도는 넉넉하다고 하면, 쉬지 않고 되풀이하는 대신 한참 쉰다", async () => {
  const { d, post } = desk();
  let calls = 0;
  const s = serve({ post, pace: { ...PACE, again: 10, sick: 150 }, tools: fake({ callTool: async () => { calls++; throw halt("full"); } }) });
  d.asks.push({ id: "q1", tool: "agy", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  const end = s.state.agy.until ?? 0;
  await until(() => s.state.agy.ok, "쉬었다 돌아오기");
  assert.ok(end && Date.now() >= end, "한도를 읽은 것만으로 일찍 풀지 않는다");
  await s.stop();
  assert.equal(calls, 1);
});
test("로그인을 거절당하면 다시 로그인할 때까지 쉰다. 로그인을 가릴 수 없는 안티그래비티는 처음에는 한도 읽기로 풀고, 또 거절당하면 쉰다", async () => {
  const { d, post } = desk();
  let mark = "앞 로그인";
  const s = serve({ post, pace: { ...PACE, sick: 10_000, longer: [1, 4, 48] }, tools: fake({ markOf: (/** @type {string} */ t) => (t === "codex" ? mark : ""), callTool: async () => { throw halt("login"); } }) });
  const no = async (/** @type {string} */ tool, n = d.answers.length + 1) => { d.asks.push({ id: `q${n}`, tool, ...paper }); d.knock++; await until(() => d.answers.length === n, "답하지 못했다는 알림"); };
  await no("codex");
  await rest(100);
  assert.deepEqual([d.answers[0].why, s.state.codex.why], ["login", "login"], "한도를 읽은 것만으로 풀지 않는다");
  mark = "새 로그인";
  await until(() => s.state.codex.ok, "새로 로그인한 것");
  await no("agy");
  await until(() => s.state.agy.ok, "한도를 읽어 다시 본 것", 1_000);
  await no("agy");
  await rest(100);
  const times = [{ ...s.state.agy }];
  for (const _ of [1, 2]) { s.state.agy.ok = true; await no("agy"); times.push({ ...s.state.agy }); }
  assert.deepEqual(times.map((x) => [x.ok, x.why, Math.round(((x.until ?? 0) - x.at) / 10_000)]), [[false, "login", 1], [false, "login", 4], [false, "login", 4]], "하루까지 쉬지는 않는다");
  await s.stop();
});
test("풀릴 때를 모르는 채 잇달아 거절당하면 점점 오래 쉬고, 한 번 답하면 잊는다. 화면에 지어낸 때를 적지 않는다", async () => {
  const { d, post } = desk();
  let full = true;
  const s = serve({ post, pace: { ...PACE, again: 5, sick: 30, longer: [1, 3, 6] }, tools: fake({ callTool: async () => { if (full) throw halt("full"); return { json: {} }; } }) });
  /** @type {number[]} */
  const times = [];
  const ask = async (n = d.answers.length + 1) => {
    await until(() => s.state.codex.ok, "쉬었다 돌아오기");
    d.asks.push({ id: `q${n}`, tool: "codex", ...paper });
    d.knock++;
    await until(() => d.answers.length === n, "답");
    const { until: end, noAt } = s.state.codex;
    times.push(end ? Math.round((end - noAt) / 30) : 0);
  };
  for (let n = 0; n < 4; n++) await ask();
  assert.deepEqual([d.answers[0].why, d.answers[0].tools.codex.why], ["full", "sick"], "한도가 찼는지 알 수 없다");
  full = false;
  await ask();
  full = true;
  await ask();
  await s.stop();
  assert.deepEqual(times, [1, 3, 6, 6, 0, 1]);
});
test("함께 부른 셋이 나란히 거절당한 것은 한 번으로 센다", async () => {
  for (const [why, times] of /** @type {const} */ ([["full", 1], ["login", 0]])) {
    const { d, post } = desk();
    let n = 0;
    const s = serve({ post, pace: { ...PACE, again: 5_000, sick: 10_000, longer: [1, 4, 48] }, tools: fake({ markOf: () => "", callTool: async () => { await rest(20 + 5 * n++); throw halt(why); } }) });
    d.asks.push(...[1, 2, 3].map((i) => ({ id: `q${i}`, tool: "agy", ...paper })));
    await until(() => d.answers.length === 3, "세 답");
    const { no, until: end, noAt } = s.state.agy;
    assert.deepEqual([no, end && Math.round((end - noAt) / 10_000)], [1, times || undefined]);
    await s.stop();
  }
});
test("한도를 읽는 도중에 계정이 바뀌면, 새 계정의 한도까지 읽고 나서 부를지 정한다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", swap = false;
  /** @type {string[]} */
  const calls = [];
  const s = serve({ post, pace: { ...PACE, stale: { ...PACE.stale, claude: 0 } }, tools: fake({
    markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"),
    readLimit: async (/** @type {string} */ t) => { const pay = t === "claude" && mark === "돈이 나가는 계정"; if (t === "claude" && swap) { await rest(5); mark = "돈이 나가는 계정"; } return { used: 0.1, ...(pay ? { pay } : {}) }; },
    callTool: async () => { calls.push(mark); return { json: {} }; },
  }) });
  await until(() => s.state.claude.ok, "처음 읽은 것");
  swap = true;
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  d.knock++;
  await until(() => d.answers.length, "부르지 않았다는 알림");
  await s.stop();
  assert.deepEqual([d.answers[0].why, calls], ["pay", []]);
});
test("한도를 읽어 거의 찼으면 부르지 않는다", async () => {
  const { d, post } = desk();
  let calls = 0;
  const s = serve({ post, pace: PACE, tools: fake({ readLimit: async (/** @type {string} */ t) => (t === "codex" ? { used: 0.98, until: Date.now() + 9_000 } : { used: 0 }), callTool: async () => { calls++; return { json: {} }; } }) });
  d.asks.push({ id: "q1", tool: "codex", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  await s.stop();
  assert.deepEqual([d.answers[0].why, calls], ["full", 0]);
});
test("한도를 읽느라 물음의 시간이 절반도 남지 않았으면 부르지 않는다 — 답하기 전에 끊길 것에 한도를 쓰지 않게", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", calls = 0;
  const s = serve({ post, pace: PACE, tools: fake({ markOf: (/** @type {string} */ t) => (t === "claude" ? mark : "m"), readLimit: only("claude", async () => { if (mark !== "앞 계정") await rest(300); return { used: 0.1 }; }, { used: 0 }), callTool: async () => { calls++; return { json: {} }; } }) });
  await until(() => s.state.claude.ok, "첫 한도 읽기");
  mark = "새 계정";
  d.asks.push({ id: "q1", tool: "claude", ...paper, ms: 360 });
  d.knock++;
  await until(() => d.answers.length, "답하지 못했다는 알림");
  assert.deepEqual([d.answers[0].why, calls], ["sick", 0]);
  await s.stop();
});
test("한도를 못 읽으면 남은 여유만큼만 지난 값을 믿는다. 그 뒤로는 모르는 것으로 본다", async () => {
  // 37%를 썼으면 여유가 60%라 240ms, 87%를 썼으면 10%라 40ms 동안 믿는다
  for (const [used, trusted] of [[0.37, 239], [0.87, 39]]) {
    const { post } = desk();
    let broken = false, reads = 0;
    const s = serve({ post, pace: { ...PACE, limit: { ...PACE.limit, claude: 20 }, again: 20 }, tools: fake({ readLimit: only("claude", () => { reads++; if (broken) throw halt("bad"); return { used }; }, { used: 0 }) }) });
    await until(() => s.state.claude.ok, "처음 읽은 것");
    broken = true;
    const from = reads;
    await until(() => reads > from, "못 읽기");
    const held = Date.now() - s.state.claude.sure;
    assert.ok(s.state.claude.ok || held >= trusted, `${held}ms 만에 멈췄다`);
    await until(() => s.state.claude.why === "sick", "오래된 것");
    assert.ok(Date.now() - s.state.claude.sure >= trusted);
    broken = false;
    await until(() => s.state.claude.ok, "다시 읽은 것");
    await s.stop();
  }
});
test("지난 값을 믿기로 한 때가 지났으면, 그 사이에 한 번 못 읽었더라도 부르기 바로 앞에서 다시 읽는다", async () => {
  const { d, post } = desk();
  let broken = false, reads = 0, calls = 0;
  const s = serve({ post, pace: { ...PACE, limit: { ...PACE.limit, claude: 20 }, again: 10_000 }, tools: fake({ readLimit: only("claude", () => { reads++; if (broken) throw halt("bad"); return { used: 0.37 }; }, { used: 0 }), callTool: async () => { calls++; return { json: {} }; } }) });
  await until(() => s.state.claude.ok, "처음 읽은 것");
  broken = true;
  const from = reads;
  await until(() => reads > from, "못 읽기");
  // 37%를 썼으면 240ms 동안 믿는다. 부르기 앞에 다시 읽는 간격(500ms)은 그보다 길다
  await until(() => Date.now() - s.state.claude.sure > 260, "믿기로 한 때가 지나기");
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  d.knock++;
  await until(() => d.answers.length, "답하지 못했다는 알림");
  await s.stop();
  assert.deepEqual([d.answers[0].why, calls, reads - from], ["sick", 0, 2]);
});
test("쉬는 동안 계정이 바뀌어도 한 번만 다시 읽는다", async () => {
  const { d, post } = desk();
  let mark = "앞 계정", reads = 0;
  const s = serve({ post, pace: { ...PACE, again: 10_000, sick: 10_000 }, tools: fake({ markOf: (/** @type {string} */ t) => (t === "codex" ? mark : "m"), readLimit: only("codex", () => { reads++; return { used: 0 }; }, { used: 0 }), callTool: async () => { throw halt("bad"); } }) });
  d.asks.push(...[1, 2, 3].map((n) => ({ id: `q${n}`, tool: "codex", ...paper })));
  await until(() => s.state.codex.why === "sick", "쉬기");
  const from = reads;
  mark = "새 계정";
  await rest(120);
  await s.stop();
  assert.deepEqual([reads - from, s.state.codex.why], [1, "sick"]);
});
test("PC 가 잠들었다 깨면 번호가 그대로여도 처음부터 다시 본다", async () => {
  const { d, post } = desk();
  const s = serve({ post, pace: { ...PACE, slept: 300 }, tools: fake() });
  await until(() => d.visits.length > 5 && d.visits.at(-1).rev === 1, "여러 번 들르기");
  const from = d.visits.length;
  for (const end = Date.now() + 350; Date.now() < end;); // 잠든 동안에는 아무것도 돌지 않는다
  await until(() => d.visits.length > from + 1, "깨서 들르기");
  await s.stop();
  assert.ok(d.visits.slice(from).some((v) => v.rev === -1 && v.knock === -1));
});
test("한도를 읽지 못하면 부르지 않고 곧 다시 읽는다. 또 못 읽으면 천천히 다시 읽는다", async () => {
  const { d, post } = desk();
  let left = 1, reads = 0, calls = 0;
  const s = serve({ post, pace: { ...PACE, again: 5_000, retry: 300 }, tools: fake({ readLimit: async (/** @type {string} */ t) => { if (t === "agy" && (reads++, left-- > 0)) throw halt("late"); return { used: 0 }; }, callTool: async () => { calls++; return { json: {} }; } }) });
  d.asks.push({ id: "q1", tool: "agy", ...paper });
  await until(() => d.answers.length, "답하지 못했다는 알림");
  assert.deepEqual([d.answers[0].why, calls], ["sick", 0], "한도를 모르는 채로는 부르지 않는다");
  await until(() => s.state.agy.ok, "다시 읽은 것", 2_000);
  await s.stop();
  left = 9; reads = 0;
  const slow = serve({ post, pace: { ...PACE, again: 5_000 }, tools: fake({ readLimit: async (/** @type {string} */ t) => { if (t === "agy" && (reads++, left-- > 0)) throw halt("late"); return { used: 0 }; } }) });
  await until(() => reads === 2, "곧 다시 읽기");
  await rest(150);
  await slow.stop();
  assert.equal(reads, 2, "늘 못 읽는 것을 쉬지 않고 되풀이하지 않는다");
});
test("잇달아 세 번 못 읽을 답이 나오면 그 프로그램은 쉬고, 그 뒤 한 번 더 틀리면 바로 다시 쉰다", async () => {
  const { d, post } = desk();
  let calls = 0;
  const s = serve({ post, pace: PACE, tools: fake({ callTool: async () => { calls++; throw halt("bad"); } }) });
  d.asks.push(...[1, 2, 3].map((n) => ({ id: `q${n}`, tool: "agy", ...paper })));
  await until(() => d.answers.length === 3, "세 답");
  assert.deepEqual([d.answers[2].why, d.answers[2].tools.agy.why, s.state.claude.ok], ["bad", "sick", true]);
  await until(() => s.state.agy.ok, "쉬었다 돌아오기");
  d.asks.push({ id: "q4", tool: "agy", ...paper });
  d.knock++;
  await until(() => d.answers.length === 4, "네 번째 답");
  await s.stop();
  assert.deepEqual([d.answers[3].tools.agy.why, calls], ["sick", 4]);
});
test("잇달아 답하지 못해 쉬는 동안에는 한도를 한 번 못 읽어도 일찍 풀리지 않는다", async () => {
  const { d, post } = desk();
  let broken = false, reads = 0;
  const s = serve({ post, pace: { ...PACE, again: 20, sick: 1_000 }, tools: fake({ readLimit: async (/** @type {string} */ t) => { if (t === "agy") { reads++; if (broken) { broken = false; throw halt("late"); } } return { used: 0 }; }, callTool: async () => { throw halt("bad"); } }) });
  d.asks.push(...[1, 2, 3].map((n) => ({ id: `q${n}`, tool: "agy", ...paper })));
  await until(() => s.state.agy.why === "sick", "쉬기");
  const end = s.state.agy.until ?? 0;
  broken = true;
  const from = reads;
  // 몇 번 읽었나로 재면 바쁜 PC 에서 흔들린다. 풀린 때만 본다
  await until(() => s.state.agy.ok, "쉬었다 돌아오기");
  assert.ok(Date.now() >= end, "쉬기로 한 때보다 일찍 풀림");
  assert.ok(!broken && reads > from + 1, "쉬는 동안 한 번 못 읽고, 그 뒤에 다시 읽었어야 한다");
  await s.stop();
});
test("심사는 둘까지 함께 시작하고, 시작하지 못한 것은 잠시 두고 그 뒤의 것을 먼저 한다", async () => {
  const { d, post } = desk();
  let now = 0, most = 0;
  d.start = [1, 2, 3, 4].map((n) => ({ id: `i${n}`, month: "2026-12" }));
  d.run = async (job) => {
    most = Math.max(most, ++now);
    await rest(10);
    now--;
    if (job.id === "i1") throw new Error("자료가 이상함");
    d.start = d.start.filter((x) => x.id !== job.id);
    return { ok: true, points: 1 };
  };
  const s = serve({ post, pace: { ...PACE, rest: 5_000 }, tools: fake() });
  await until(() => d.start.length === 1, "나머지 심사");
  await s.stop();
  assert.equal(most, 2);
  assert.deepEqual([d.start[0].id, d.runs.filter((r) => r.id === "i1").length], ["i1", 1], "실패한 것을 곧바로 되풀이하지 않는다");
});
test("심사가 모두 끝나면 감사를 시작한다", async () => {
  const { d, post } = desk();
  d.audit = "2026-12";
  d.run = async () => { d.audit = undefined; return { ok: true, flags: 0 }; };
  const s = serve({ post, pace: PACE, tools: fake() });
  await until(() => d.runs.length, "감사");
  await s.stop();
  assert.deepEqual(d.runs, [{ action: "audit.run", month: "2026-12" }]);
});
test("서버에 닿지 못하면 간격을 늘리고, 이어지면 처음부터 다시 보고 상태도 다시 알린다", async () => {
  const { d, post } = desk();
  let down = true, tries = 0;
  /** @type {string[]} */
  const said = [];
  d.over = () => { if (down) { tries++; throw new Error("끊김"); } };
  const s = serve({ post, log: (t) => said.push(t), pace: PACE, tools: fake() });
  await until(() => tries > 2, "몇 번 더 해 보기");
  down = false;
  await until(() => d.visits.length, "이어짐");
  await s.stop();
  assert.ok(d.visits[0].tools && d.visits[0].rev === -1 && d.visits[0].knock === -1);
  assert.deepEqual(said.filter((t) => /들르지|이어짐/.test(t)), ["서버에 들르지 못함 — 끊김", "서버와 다시 이어짐"], "같은 말을 되풀이해 적지 않는다");
});
test("답을 보내다 끊기면 다시 보내고, 서버가 이 PC 를 모른다고 하면 그만둔다", async () => {
  const { d, post } = desk();
  let left = 2;
  d.over = (body) => { if (body.action === "pc.answer" && left-- > 0) throw new Error("끊김"); };
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  const s = serve({ post, pace: PACE, tools: fake() });
  await until(() => d.answers.length, "세 번째에 보낸 답");
  let tried = 0;
  d.over = (body) => { if (body.action === "pc.answer") { tried++; throw Object.assign(new Error("모르는 PC"), { status: 401 }); } };
  d.asks.push({ id: "q2", tool: "claude", ...paper });
  d.knock++;
  await until(() => tried, "거절");
  await rest(40);
  await s.stop();
  assert.equal(tried, 1);
});
test("심사기를 멈추느라 끊긴 것은 답하지 못했다고 알리지 않는다 — 서버가 켜져 있는 PC 에 다시 묻게", async () => {
  const { d, post } = desk();
  /** @type {() => void} */
  let cut = () => undefined;
  const s = serve({ post, pace: PACE, tools: fake({ callTool: () => new Promise((_, no) => { cut = () => no(halt("bad")); }) }) });
  d.asks.push({ id: "q1", tool: "claude", ...paper });
  await until(() => d.visits.some((v) => v.have.length), "부르기");
  await s.stop();
  cut();
  await rest(30);
  assert.equal(d.answers.length, 0);
});
test("한도를 읽는 도중에 멈춰도 답하지 못했다고 알리지 않고, 새로 부르지도 않는다", async () => {
  // 지난 값을 더 믿을 수 없을 때와 아직 믿을 때
  for (const trust of [1, 100_000]) {
    const { d, post } = desk();
    let calls = 0, slow = false;
    /** @type {() => void} */
    let cut = () => undefined;
    const s = serve({ post, pace: { ...PACE, trust, stale: { ...PACE.stale, claude: 1 } }, tools: fake({ readLimit: only("claude", () => (slow ? new Promise((_, no) => { cut = () => no(halt("bad")); }) : { used: 0.1 }), { used: 0 }), callTool: async () => { calls++; return { json: {} }; } }) });
    await until(() => s.state.claude.ok, "처음 읽은 것");
    slow = true;
    await rest(5);
    d.asks.push({ id: "q1", tool: "claude", ...paper });
    d.knock++;
    await until(() => d.visits.some((v) => v.have.length), "물음을 받아 한도부터 읽기");
    await s.stop();
    cut();
    await rest(30);
    assert.deepEqual([d.answers.length, calls], [0, 0]);
  }
});
test("판이 다르다고 하면 아무것도 맡지 않고 쉰다", async () => {
  const { d, post } = desk();
  d.over = (body) => { d.visits.push(body); return { old: true, rev: 1, knock: 1, asks: [], start: [] }; };
  const s = serve({ post, pace: PACE, tools: fake() });
  await rest(70);
  await s.stop();
  assert.ok(d.visits.length <= 4, `${d.visits.length}번 들렀다`);
});
test("같은 열쇠를 다른 PC 가 쓰고 있다고 하면 까닭을 한 번 적고 쉰다", async () => {
  const { d, post } = desk();
  /** @type {string[]} */
  const said = [];
  d.over = (body) => { d.visits.push(body); return { twin: true, rev: 1, knock: 1, asks: [], start: [] }; };
  const s = serve({ post, log: (t) => said.push(t), pace: PACE, tools: fake() });
  await until(() => d.visits.length > 2, "몇 번 더 들르기");
  await s.stop();
  assert.equal(said.filter((t) => /같은 열쇠를 다른 PC가/.test(t)).length, 1);
});
test("모르는 모양의 물음은 부르지 않는다 — 모델 이름이 명령 줄에 들어간다", async () => {
  const { d, post } = desk();
  let calls = 0;
  d.asks.push({ id: "q1", tool: "claude", ...paper, model: "--dangerous x" }, { id: "q2", tool: "claude", ...paper, kind: "../x" }, { id: "q3", tool: "bash", ...paper }, { id: "q4", tool: "claude", ...paper });
  const s = serve({ post, pace: PACE, tools: fake({ callTool: async () => { calls++; return { json: {} }; } }) });
  await until(() => d.answers.length, "제대로 된 물음의 답");
  await rest(20);
  await s.stop();
  assert.deepEqual([calls, d.answers.map((a) => a.id)], [1, ["q4"]]);
});
