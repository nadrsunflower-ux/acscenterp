// ============================================================
//  심사기 창구의 시험 — 누구의 PC 에 맡기나 · 답이 없을 때 어떻게 하나 · 무엇부터 시작하나
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import type { Job, PerfItem } from "../model";
import { AUDITORS, JUDGES } from "../panel";
import { OLD_ON_MS, ON_MS, PC_VERSION, TOOLS, haltText, setupOf, stateText, stopOf, type Pc, type Tool, type ToolState } from "../pcs";
import { YIELD_MS, fateOf, isTaken, nextUp, pick, toolsOf, type Ask } from "./desk";
import { LEASE_MS } from "./jobs";
import { pcsOf } from "./store";

const NOW = Date.UTC(2027, 0, 5, 3, 0);
const ok = (...tools: Tool[]) => Object.fromEntries(tools.map((t) => [t, { ok: true }])) as Record<Tool, ToolState>;
const pc = (id: string, p: Partial<Pc> = {}): Pc => ({ id, who: `${id} 주인`, label: id, made: 0, judge: true, linked: false, used: 0, at: NOW, on: true, tools: ok(...TOOLS), v: PC_VERSION, ...p });
const ask = (id: string, p: Partial<Ask> = {}): Ask => ({ id, kind: "judge", tool: "claude", model: "m", effort: "low", who: "심사 1", user: Buffer.alloc(0), at: NOW - 1_000, until: NOW + 100_000, ...p });
const ids = (x: { mine: Ask[] }) => x.mine.map((a) => a.id);
const room = { claude: 3, codex: 3, agy: 3 };

test("오래 기다린 물음부터, 빈자리만큼 맡는다", () => {
  const a = pc("a");
  const asks = [ask("셋째", { at: NOW - 1 }), ask("첫째", { at: NOW - 30 }), ask("둘째", { at: NOW - 20 })];
  assert.deepEqual(ids(pick(asks, a, [a], room, [], NOW)), ["첫째", "둘째", "셋째"]);
  const two = pick(asks, a, [a], { claude: 2 }, [], NOW);
  assert.deepEqual([ids(two), two.left], [["첫째", "둘째"], true], "못 맡은 것이 남았다고 알린다");
});
test("부를 수 없는 프로그램 · 이미 답하지 못한 것 · 남의 PC 만 되는 것 · 끝난 것은 맡지 않는다", () => {
  const a = pc("a", { tools: { ...ok("codex", "agy"), claude: { ok: false, why: "full" } } });
  const asks = [
    ask("클로드"), ask("답하지 못한 것", { tool: "codex", tried: ["a"] }), ask("남의 글 정리", { tool: "codex", only: "b 주인" }), ask("늦은 것", { tool: "codex", until: NOW - 1 }),
    ask("답이 온 것", { tool: "codex", answer: "{}" }), ask("남이 맡은 것", { tool: "codex", by: "b" }), ask("될 것", { tool: "codex" }), ask("내 글 정리", { tool: "agy", only: "a 주인" }),
  ];
  const got = pick(asks, a, [a, pc("b")], room, [], NOW);
  assert.deepEqual([ids(got), got.left], [["될 것", "내 글 정리"], false]);
});
test("맡긴 것으로 적혔는데 받지 못했으면 다시 준다 — 답하고 있는 것은 다시 주지 않는다", () => {
  const a = pc("a");
  const asks = [ask("잃은 것", { by: "a" }), ask("답하는 중", { by: "a" }), ask("못 한다고 한 것", { by: "a", error: { why: "bad" } })];
  assert.deepEqual(ids(pick(asks, a, [a], room, ["답하는 중"], NOW)), ["잃은 것"]);
});
test("한 심사의 세 물음은 되도록 서로 다른 사람의 PC 로 간다", () => {
  const [a, b] = [pc("a"), pc("b")];
  const asks = TOOLS.map((tool, i) => ask(tool, { tool, room: "r", at: NOW - 100 + i }));
  const first = pick(asks, a, [a, b], room, [], NOW);
  assert.deepEqual([ids(first), first.left], [["claude"], true], "켜진 PC 가 둘이면 하나만 맡고 나머지는 양보한다");
  assert.deepEqual(ids(pick(asks, a, [a], room, [], NOW)), [...TOOLS], "저 혼자 켜져 있으면 셋 다 맡는다");
  assert.deepEqual(ids(pick(asks, a, [a, pc("a2", { who: "a 주인" })], room, [], NOW)), [...TOOLS], "같은 사람의 다른 PC 에는 양보하지 않는다");
  const next = asks.slice(1).map((x) => ({ ...x, sat: ["a 주인"] }));
  assert.deepEqual(ids(pick(next, a, [a, b], room, [], NOW)), [], "이미 하나를 맡은 사람은 둘째를 양보한다");
  assert.deepEqual(ids(pick(next, b, [a, b], room, [], NOW)), ["codex", "agy"], "둘뿐이면 셋 가운데 둘은 한 사람이 맡을 수밖에 없다");
  assert.deepEqual(ids(pick(next, b, [a, b, pc("c")], room, [], NOW)), ["codex"], "셋이면 하나씩 나눈다");
  assert.deepEqual(ids(pick(next, a, [a, pc("b", { tools: ok("claude") })], room, [], NOW)), ["codex", "agy"], "다른 PC 가 그 프로그램을 못 부르면 양보하지 않는다");
  assert.deepEqual(ids(pick(next.map((x) => ({ ...x, at: NOW - YIELD_MS })), a, [a, b], room, [], NOW)), ["codex", "agy"], "기다려도 가져가지 않으면 맡는다");
});
test("같은 심사의 다른 물음을 지금 쥐고 있는 사람도 이미 맡은 사람이다 — 들르기를 한꺼번에 여럿 보내도 셋을 도맡지 못한다", () => {
  const [a, b] = [pc("a"), pc("b")];
  const [one, two, three] = TOOLS.map((tool, i) => ask(tool, { tool, room: "r", at: NOW - 100 + i }));
  const held = [{ ...one, by: "a" }, two, three];
  assert.deepEqual(ids(pick(held, a, [a, b], room, ["claude"], NOW)), [], "적어 둔 것(sat)이 없어도 양보한다");
  assert.deepEqual(ids(pick(held, a, [a, pc("a2", { who: "a 주인" })], room, ["claude"], NOW)), ["codex", "agy"], "맡을 다른 사람이 없으면 이어서 맡는다");
  assert.deepEqual(ids(pick([{ ...one, room: "다른 심사", by: "a" }, { ...two, sat: [] }], a, [a, b], room, ["claude"], NOW)), ["codex"], "다른 심사의 물음은 세지 않는다");
  assert.deepEqual(ids(pick([{ ...one, by: "a" }, { ...two, by: "a" }], a, [a, b], room, [], NOW)), ["claude", "codex"], "제 것으로 적힌 것을 잃었으면 양보하지 않고 다시 받는다");
});
test("다시 묻는 물음은 앞서 맡았던 사람에게 가장 나중에 간다", () => {
  const [a, b, c] = [pc("a"), pc("b"), pc("c")];
  const again = [ask("다시", { room: "r2", sat: ["a 주인", "b 주인"] })];
  assert.deepEqual([a, b, c].map((p) => ids(pick(again, p, [a, b, c], room, [], NOW)).length), [0, 0, 1]);
  assert.deepEqual(ids(pick(again, a, [a, b], room, [], NOW)), ["다시"], "모두 맡았던 사람이면 누구나 다시 맡는다");
});
test("성과에 적힌 사람의 PC 는 그 성과의 심사를 다른 사람의 PC 에 양보한다", () => {
  const [a, b] = [pc("a"), pc("b")];
  const mine = [ask("내 성과", { about: ["a 주인"] })];
  assert.deepEqual(ids(pick(mine, a, [a, b], room, [], NOW)), []);
  assert.deepEqual(ids(pick(mine, b, [a, b], room, [], NOW)), ["내 성과"]);
  assert.deepEqual(ids(pick(mine, a, [a], room, [], NOW)), ["내 성과"], "다른 사람의 PC 가 없으면 맡는다 — 누가 답했는지는 기록에 남는다");
  assert.deepEqual(ids(pick([ask("둘의 성과", { about: ["a 주인", "b 주인"] })], a, [a, b], room, [], NOW)), ["둘의 성과"], "모두 적혔으면 양보할 까닭이 없다");
});

test("맡은 PC 가 켜져 있으면 기다리고, 꺼지면 다른 PC 에 내놓고, 아무도 없으면 까닭을 적는다", () => {
  const [a, b] = [pc("a"), pc("b")];
  const off = pc("a", { on: false });
  assert.equal(fateOf(ask("x"), [a], NOW).then, "wait", "아직 아무도 맡지 않았다");
  assert.equal(fateOf(ask("x", { by: "a" }), [a], NOW).then, "wait");
  assert.equal(fateOf(ask("x", { by: "a" }), [off, b], NOW).then, "release");
  assert.deepEqual(fateOf(ask("x", { by: "a" }), [off], NOW), { then: "out", text: "심사 1: 켜진 PC가 없음" });
  assert.equal(fateOf(ask("x", { by: "a", error: { why: "full" }, tried: ["a"] }), [a, b], NOW).then, "release");
  const full = pc("a", { tools: { claude: { ok: false, why: "full", until: NOW + 7200_000 } } });
  assert.deepEqual(fateOf(ask("x", { by: "a", error: { why: "full" }, tried: ["a"] }), [full], NOW), { then: "out", text: "심사 1: 클로드 구독의 한도가 거의 차서 쉬는 중, 14시에 풀림" });
  assert.equal(fateOf(ask("x", { only: "a 주인" }), [off, b], NOW).then, "out", "본인 PC 만 되는 것은 남의 PC 가 켜져 있어도 소용없다");
});
test("답이 늦거나 읽을 수 없으면 실패로 보고 다시 묻는다 — 프로그램이 한 말은 옮기지 않는다", () => {
  assert.deepEqual(fateOf(ask("x", { by: "a", error: { why: "late" } }), [pc("a")], NOW), { then: "bad", text: "심사 1: 정해진 시간 안에 답하지 못했습니다." });
  assert.equal(fateOf(ask("x", { by: "a", error: { why: "bad" } }), [], NOW).then, "bad");
});

const job = (step: Job["step"], p: Partial<Job> = {}): Job => ({ step, month: "2026-12", startedAt: NOW - 1_000, updatedAt: NOW - 1_000, done: [], ...p });
const item = (no: number, j?: Job, p: Partial<PerfItem> = {}) => ({ id: `i${no}`, no, jobs: j && { "2026-12": j }, ...p }) as Pick<PerfItem, "id" | "no" | "void" | "jobs">;
const all = JUDGES.map((j) => j.key);
const up = (items: Pick<PerfItem, "id" | "no" | "void" | "jobs">[], on = all, open: (m: string) => boolean = () => true) => nextUp(items, open, on, NOW);
test("줄에 먼저 선 것부터 시작한다 — 끝난 것 · 실패한 것 · 뺀 것 · 닫힌 달은 시작하지 않는다", () => {
  const items = [item(1, job("queued", { startedAt: NOW - 5 })), item(2, job("queued", { startedAt: NOW - 50 })), item(3), item(4, job("failed")), item(5, job("queued"), { void: { by: "a", at: 0, reason: "" } }), item(6, job("queued", { startedAt: NOW - 50 }))];
  assert.deepEqual(up(items).start.map((s) => s.id), ["i2", "i6", "i1"]);
  assert.deepEqual(up(items, all, () => false), { start: [], busy: new Set() });
});
test("부를 수 있는 심사가 둘은 되어야 시작한다 — 줄에 선 것이 있으면 그 달의 감사는 기다린다", () => {
  const items = [item(1, job("queued"))];
  assert.deepEqual(up(items, ["claude"]), { start: [], busy: new Set(["2026-12"]) });
  assert.equal(up(items, ["claude", "gemini"]).start.length, 1);
});
test("답하지 못한 심사가 돌아왔을 때만 그 심사를 다시 부르고, 기다리는 동안 감사를 막지 않는다", () => {
  const items = [item(1, job("queued", { need: ["gpt"] }))];
  assert.deepEqual(up(items, ["claude", "gemini"]), { start: [], busy: new Set() });
  assert.deepEqual(up(items, ["gpt"]).start, [{ id: "i1", month: "2026-12" }], "그 하나만 켜져 있어도 된다");
});
test("도는 심사는 끊긴 것으로 볼 때까지 두고, 쉬는 것은 때가 되면 다시 본다", () => {
  const run = up([item(1, job("judge"))]);
  assert.deepEqual([run.start.length, run.wake], [0, NOW - 1_000 + LEASE_MS]);
  assert.equal(up([item(1, job("judge", { updatedAt: NOW - LEASE_MS }))]).start.length, 1, "소식이 끊긴 심사는 다시 시작한다");
  const soon = up([item(1, job("queued", { until: NOW + 60_000 }))]);
  assert.deepEqual([soon.start.length, soon.wake, soon.busy.size], [0, NOW + 60_000, 1], "곧 부를 것이 있으면 감사도 그 뒤에 한다");
  const far = up([item(1, job("queued", { until: NOW + 86_400_000 }))]);
  assert.deepEqual([far.start.length, far.busy.size], [0, 0], "내일 부를 것은 감사를 막지 않는다");
});

test("심사기가 보낸 상태에서 아는 칸만 남긴다", () => {
  assert.deepEqual(toolsOf({ claude: { ok: true, why: "full", until: 5, secret: "x" }, codex: { ok: false, why: "이상한 말", until: "x" }, agy: { ok: "yes" }, other: { ok: true } }), { claude: { ok: true }, codex: { ok: false, why: "none" } });
  assert.deepEqual(toolsOf({ agy: { ok: false, why: "full", until: 7 }, claude: { ok: false, why: "pay" } }), { claude: { ok: false, why: "pay" }, agy: { ok: false, why: "full", until: 7 } });
  assert.deepEqual([toolsOf(null), toolsOf("x"), toolsOf([1])], [{}, {}, {}]);
  const far = toolsOf({ agy: { ok: false, why: "full", until: 9e15 } }).agy!.until!;
  assert.ok(far > Date.now() + 39 * 86_400_000 && far < Date.now() + 41 * 86_400_000, "터무니없이 먼 때를 적어 보내도 한 달 남짓으로 본다");
});

test("같은 열쇠를 두 PC 에서 돌리면 먼저 켜진 쪽만 일을 맡는다", () => {
  const was = { at: NOW - 60_000, here: "사무실" };
  assert.equal(isTaken(was, "집", NOW), true);
  assert.equal(isTaken(was, "사무실", NOW), false, "같은 PC 에서 껐다 켜거나 다시 깐 것이다");
  assert.equal(isTaken({ ...was, at: NOW - ON_MS }, "집", NOW), false, "앞의 것이 꺼졌으면 이어받는다");
  assert.deepEqual([isTaken(undefined, "집", NOW), isTaken({ at: NOW }, "집", NOW), isTaken(was, undefined, NOW)], [false, false, false]);
});

test("심사를 시작하지 못하는 까닭을 사람이 할 수 있는 일로 적는다", () => {
  const nameOf = (id: string) => id.replace(" 주인", "");
  const stop = (pcs: Pc[]) => stopOf(pcs, JUDGES, nameOf, NOW);
  assert.match(stop([])!, /PC가 아직 없습니다/);
  assert.match(stop([pc("가", { on: false }), pc("나", { on: false })])!, /꺼져 있습니다\. 가 · 나 님의 PC가 켜지면/);
  assert.match(stop([pc("가", { v: PC_VERSION + 1 })])!, /옛것입니다/);
  assert.equal(stop([pc("가")]), undefined);
  assert.equal(stop([pc("가", { tools: ok("claude") }), pc("나", { tools: ok("agy") })]), undefined, "둘이 하나씩만 불러도 시작한다");
  assert.equal(stop([pc("가", { tools: { ...ok("claude"), codex: { ok: false, why: "login" }, agy: { ok: false, why: "sick" } } })]), "심사 2: 코덱스 로그인이 없거나 오래됨. 심사 3: 안티그래비티의 답이나 남은 한도를 받지 못해 쉬는 중. 셋 가운데 둘을 부를 수 있게 되면 저절로 이어집니다.");
  assert.equal(haltText([pc("가", { tools: { claude: { ok: false, why: "pay" } } }), pc("나", { tools: { claude: { ok: false, why: "sick" } } })], "claude", NOW), "클로드 계정에서 돈이 나갈 수 있어 부르지 않음", "사람이 고칠 수 있는 까닭을 먼저 적는다");
  assert.equal(stopOf([pc("가", { tools: { claude: { ok: true }, codex: { ok: false, why: "login" } } })], AUDITORS, nameOf, NOW), "감사 1: 코덱스 로그인이 없거나 오래됨. 감사 3: 켜진 PC에 안티그래비티가 없음. 셋 가운데 둘을 부를 수 있게 되면 저절로 이어집니다.", "감사도 하나만 부를 수 있으면 시작하지 않는다");
  assert.equal(haltText([pc("가", { tools: { agy: { ok: false, why: "full", until: NOW + 86_400_000 } } })], "agy", NOW), "안티그래비티 구독의 한도가 거의 차서 쉬는 중, 1월 6일 12시에 풀림");
  assert.equal(haltText([pc("가", { tools: {} })], "codex", NOW), "켜진 PC에 코덱스가 없음");
});
test("PC 하나의 상태와 설치 명령", () => {
  assert.deepEqual([{ ok: true }, { ok: false, why: "full" as const, until: NOW + 3600_000 }, { ok: false, why: "full" as const, until: NOW - 1 }, { ok: false, why: "login" as const }, { ok: false, why: "pay" as const, until: NOW + 3600_000 }, undefined].map((s) => stateText(s, NOW)), ["부를 수 있음", "한도가 거의 참, 13시에 풀림", "한도가 거의 참", "로그인이 없거나 오래됨", "돈이 나갈 수 있어 부르지 않음", "없음"]);
  assert.match(setupOf("ab12.열쇠").win, /^\$f="\$env:TEMP\\neander-judge\.mjs"; iwr .*setup\.mjs -OutFile \$f; node \$f ab12\.열쇠$/);
  assert.ok(setupOf().mac.endsWith("/tmp/neander-judge.mjs"));
});
test("소식이 90초 넘게 없는 PC 는 꺼진 것이다. 심사기가 옛것이면 5분에 한 번만 들르므로 그만큼 더 기다린다", () => {
  const rows = ["방금", "한참 전", "켠 적 없음", "옛것", "옛것도 꺼짐"].map((id) => ({ id, who: "a", label: id, hash: "", made: 0 }));
  const at = Date.now();
  const live = { "방금": { at: at - ON_MS + 5_000, v: PC_VERSION }, "한참 전": { at: at - ON_MS - 1, v: PC_VERSION }, "옛것": { at: at - 300_000, v: PC_VERSION + 1 }, "옛것도 꺼짐": { at: at - OLD_ON_MS - 1, v: PC_VERSION + 1 } };
  assert.deepEqual(pcsOf(rows, { pcs: live }).map((p) => p.on), [true, false, false, true, false]);
});
test("심사 셋은 서로 다른 회사이고, 감사는 셋 가운데 어느 프로그램이 쉬어도 이어진다", () => {
  assert.equal(new Set(JUDGES.map((j) => j.maker)).size, 3);
  assert.deepEqual(JUDGES.map((j) => j.tool).sort(), [...TOOLS].sort());
  assert.deepEqual(AUDITORS.map((a) => a.tool).sort(), [...TOOLS].sort());
  assert.equal(new Set(AUDITORS.map((a) => a.label)).size, 3);
  assert.ok(AUDITORS.every((a) => !JUDGES.some((j) => j.model === a.model)), "감사는 심사에 쓰지 않은 모델이다");
});
