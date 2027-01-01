// ============================================================
//  다음 달로 이어질 때 · 다시 심사할 것 가리기의 시험
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { appendAt, itemAt, itemsAt, linksAt, writeAt } from "../content";
import { fullOf, settle, verdictOf } from "../engine";
import type { CarriedItem, Flag, Objection, Opinion, PerfItem, PerfLink } from "../model";
import { REJUDGE_LIMIT, REJUDGE_REST_MS, RETRY_LIMIT, RULE_VERSION } from "../rules";
import { near } from "../testkit";
import { bondsOf, inputHash, sidesOf } from "./brief";
import { factsOf, type ProjectFact } from "./facts";
import { LEASE_MS, isBusy, lineUp, queued } from "./jobs";
import { onlyHelps, type Voice } from "./judge";
import { auditDue, freshSince, ledgerMoved, pendingOf, refresh } from "./state";

const DEC = "2026-12";
const JAN = "2027-01";
const ledger = (p: Partial<ProjectFact> = {}): ProjectFact => ({ id: "p1", code: "PJ-0000-01", name: "가상 계약", status: "진행 중", signed: true, done: false, live: true, settled: false, supply: 3_000_000, cost: 0, paidPct: 0, steady: false, ...p });
const books = (p?: ProjectFact) => new Map(p ? [["p1", p]] : []);
const opinion = (p: Partial<Opinion> = {}): Opinion => ({
  judge: "claude", biz: "studio", type: "sales", stage: "won", deliver: 0, paid: 0, stage0: "none", deliver0: 0, paid0: 0, already: 0, size: 3, keep: 100,
  ratings: { result: 4, own: 4, hard: 3, carry: 3, effort: 3 }, grade: "A", shares: { a: 100 }, other: 0, links: {}, ...p,
});
const bare = (p: Partial<PerfItem> = {}): PerfItem => ({
  id: "i1", no: 1, month: DEC, title: "가상 계약", summary: "계약을 맺었습니다.", biz: "studio", type: "sales", root: "가상계약", rootLabel: "가상 계약", people: [{ id: "a", did: "협상", claim: 100 }], other: 0,
  qty: [], evidence: [], entries: [], objections: [], confirms: {}, source: "self", months: {}, createdAt: 0, createdBy: "a", updatedAt: 0, money: { amount: 3_000_000, projectId: "p1" }, ...p,
});
/** 그 달에 심사를 마친 성과 */
const judged = (month: string, p: ProjectFact | undefined, o: Partial<Opinion> = {}, over: Partial<PerfItem> = {}, count = 1): PerfItem => {
  const i = bare(over);
  const op = opinion(o);
  const facts = factsOf(i, books(p), {}, month);
  const alone = bondsOf(i.id, [i], []);
  return { ...i, months: { [month]: { verdict: verdictOf(i, [op], facts, []), opinions: [op], judgedAt: 1, input: inputHash(i, month, alone), ...sidesOf(i, month, alone), judgementId: "j", rounds: 1, rule: RULE_VERSION, judgeCount: count, turns: { own: count, rest: 0 }, ...(p ? { signed: facts.signed, done: facts.done } : {}) } } };
};
const month = (items: PerfItem[], m: string, p: ProjectFact | undefined, carry: Record<string, CarriedItem> = {}) => settle({ month: m, execs: ["a"], items: refresh(items, [], m, books(p), carry), links: [], carry });
const ask = (i: PerfItem, m: string, p?: ProjectFact, now = 2) => pendingOf(i, m, { items: [i], links: [], projects: books(p) }, now);
const note = (by: string, m: string): Objection => ({ id: by, month: m, at: 1, by, kind: "share", text: "몫이 다릅니다", status: "open" });

test("지난달 계약에 이 달 입금이 들어오면 AI를 다시 부르지 않아도 입금 몫 20만 더 센다", () => {
  const item = judged(DEC, ledger());
  const dec = month([item], DEC, ledger());
  const jan = month([item], JAN, ledger({ paidPct: 100 }), dec.carry);
  const whole = fullOf(item.months[DEC].verdict) / 0.5;
  assert.ok(Math.abs(dec.items.i1.points - whole * 0.5) < 1e-9);
  assert.ok(Math.abs(jan.items.i1.points - whole * 0.2) < 1e-9, `${jan.items.i1.points} vs ${whole * 0.2}`);
  assert.deepEqual(ask(refresh([item], [], JAN, books(ledger({ paidPct: 100 })), dec.carry)[0], JAN, ledger({ paidPct: 100 })), {});
});
test("지난달에 센 계약의 금액이 늘면 다시 심사하지 않아도 늘어난 만큼만 센다 — 원가만 달라진 것은 새로 세지 않는다", () => {
  const book = (p: Partial<ProjectFact> = {}) => ledger({ paidPct: 100, cost: 1_500_000, ...p });
  const item = judged(DEC, book());
  const dec = month([item], DEC, book());
  const grown = month([item], JAN, book({ supply: 12_000_000, cost: 6_000_000 }), dec.carry);
  // 남는 돈이 네 배면 크기는 두 배 — 지난달에 센 만큼이 그대로 더 붙는다
  near(grown.items.i1.points, dec.items.i1.points);
  assert.equal(month([item], "2027-02", book({ supply: 12_000_000, cost: 6_000_000 }), grown.carry).items.i1, undefined);
  [0, 2_500_000].forEach((cost) => assert.equal(month([item], JAN, book({ cost }), dec.carry).items.i1, undefined, `원가 ${cost}`));
});
test("계약 금액이 는 달에 새로 심사했어도, 다음 달에 들어온 나머지 입금과 완료를 빠뜨리지 않는다", () => {
  const FEB = "2027-02";
  const big = { supply: 12_000_000 };
  const whole = (deliver: number) => fullOf(verdictOf(bare(), [opinion({ deliver })], factsOf(bare(), books(ledger({ ...big, paidPct: 100 })), {}, FEB), []));
  const seen = (m: string, was: PerfItem, p: ProjectFact, o: Partial<Opinion>, carry: Record<string, CarriedItem>) => {
    const i: PerfItem = { ...was, entries: [...was.entries, { id: m, month: m, at: 1, by: "a", text: "더 했습니다." }] };
    return { ...i, months: { ...i.months, [m]: { ...judged(m, p, o).months[m], verdict: verdictOf(i, [opinion(o)], factsOf(i, books(p), carry, m), []) } } };
  };
  // 12월에 300만 원을 다 해내고 다 받은 뒤, 1월에 1,200만 원으로 늘려 심사받고, 2월에 나머지가 들어온다
  const first = judged(DEC, ledger({ paidPct: 100 }), { deliver: 100 });
  const dec = month([first], DEC, ledger({ paidPct: 100 }));
  for (const [deliver, last] of [[50, { done: true, settled: true, status: "완료" }], [100, {}]] as const) {
    const janBook = ledger({ ...big, paidPct: 25 });
    const item = seen(JAN, first, janBook, { deliver }, dec.carry);
    const jan = month([item], JAN, janBook, dec.carry);
    const febBook = ledger({ ...big, paidPct: 100, ...last });
    const feb = month([item], FEB, febBook, jan.carry);
    near(dec.items.i1.points + jan.items.i1.points + feb.items.i1.points, whole(100));
    assert.equal(month([item], "2027-03", febBook, feb.carry).items.i1, undefined, "다 센 뒤에는 다시 세지 않는다");
    assert.equal(month([item], FEB, ledger({ ...janBook, cost: 0 }), jan.carry).items.i1, undefined, "움직인 것이 없으면 그대로다");
  }
});
test("앞 달 판단을 이어 쓴 달은 앞 달을 다시 심사하면 새 판단을 따른다 — 이 달에 물은 도움의 세기는 남는다", () => {
  const paid = ledger({ paidPct: 50 });
  const help = judged(DEC, undefined, { type: "trust", stage: "gave" }, { id: "i2", root: "소개", type: "trust", money: undefined });
  const tie: PerfLink = { id: "l", from: "i2", to: "i1", how: "담당자를 이어 주었습니다.", month: JAN, createdAt: 1, createdBy: "b" };
  const points = (first: PerfItem, asked: boolean) => {
    const dec = settle({ month: DEC, execs: ["a"], items: [first, help], links: [] });
    // 1월에 도움의 세기만 물어 저장해 둔 것은 12월을 다시 심사하기 전의 판단을 베낀 것이다
    const old = judged(DEC, ledger(), { deliver: 80 }).months[DEC];
    const item: PerfItem = asked ? { ...first, months: { ...first.months, [JAN]: { ...old, from: DEC, opinions: old.opinions.map((o) => ({ ...o, links: { l: 2 } })) } } } : first;
    const items = refresh([item, help], [tie], JAN, books(paid), dec.carry);
    const jan = settle({ month: JAN, execs: ["a"], items, links: [tie], carry: dec.carry });
    // 2월에 나머지가 들어왔을 때도 새 판단에서 잇고, 들어온 것이 없으면 2월에는 나오지 않는다
    const next = (p: ProjectFact) => settle({ month: "2027-02", execs: ["a"], items: refresh([item, help], [tie], "2027-02", books(p), jan.carry), links: [tie], carry: jan.carry });
    const feb = next(ledger({ paidPct: 100 }));
    assert.equal(next(paid).items.i1, undefined);
    return { jan: jan.items.i1.points, feb: feb.items.i1.points, strength: items[0].months[JAN].verdict.links.l, moved: feb.flows.length };
  };
  for (const o of [{ deliver: 20, keep: 40 }, { deliver: 80 }, { deliver: 100 }]) {
    const again = judged(DEC, ledger(), o);
    const [plain, asked] = [points(again, false), points(again, true)];
    near(asked.jan, plain.jan);
    near(asked.feb, plain.feb);
    assert.deepEqual([asked.strength, asked.moved], [2, 1]);
  }
});
test("장부만 움직인 달에 새로 이은 도움은 그 세기만 묻고, 물은 뒤에는 다시 묻지 않는다", () => {
  const paid = ledger({ paidPct: 100 });
  const item = judged(DEC, ledger());
  const help = judged(DEC, undefined, { type: "trust", stage: "gave" }, { id: "i2", root: "소개", type: "trust", money: undefined, people: [{ id: "b", did: "소개", claim: 100 }] });
  const tie: PerfLink = { id: "l", from: "i2", to: "i1", how: "담당자를 이어 주었습니다.", month: JAN, createdAt: 1, createdBy: "b" };
  const dec = settle({ month: DEC, execs: ["a", "b"], items: [item, help], links: [] });
  const look = (i: PerfItem, links: PerfLink[]) => ({ items: refresh([i, help], links, JAN, books(paid), dec.carry), links, projects: books(paid) });
  const pending = (i: PerfItem, links: PerfLink[]) => { const c = look(i, links); return pendingOf(c.items[0], JAN, c, 2); };
  assert.deepEqual([pending(item, []), pending(item, [tie])], [{}, { dirty: true }]);

  const held = look(item, [tie]).items[0].months[JAN];
  const heard: Voice[] = [{ judge: "claude", round: 1, opinion: opinion({ size: 7, stage: "talk", links: { l: 2 } }), reasons: { why: { size: "크다" }, verdict: "새 답", need: "", note: "", links: { l: "소개로 시작했다" } }, model: "m", by: "a", ms: 1 }];
  const [voice] = onlyHelps(held.opinions, [], heard, ["l"]);
  assert.deepEqual(voice.opinion, { ...item.months[DEC].opinions[0], links: { l: 2 } }, "다른 칸은 지난 판단 그대로다");
  const asked: PerfItem = { ...item, months: { ...item.months, [JAN]: { ...held, opinions: [voice.opinion] } } };
  assert.equal(asked.months[JAN].from, DEC);
  assert.deepEqual(pending(asked, [tie]), {});
  const jan = settle({ month: JAN, execs: ["a", "b"], items: look(asked, [tie]).items, links: [tie], carry: dec.carry });
  near(jan.flows[0].points, jan.items.i1.points * 0.12);
  // 이 달에 일을 덧붙이면 그때는 처음부터 다시 심사한다
  assert.deepEqual(pending({ ...asked, entries: [{ id: "e", month: JAN, at: 1, by: "a", text: "영상 네 편을 냈습니다." }] }, [tie]), { dirty: true });
});
test("도움의 세기만 물었을 때, 답하지 못한 심사의 칸은 답한 쪽의 낮은 값으로 두고 앞선 까닭은 남긴다", () => {
  const reasons = (verdict: string, links: Record<string, string> = {}) => ({ why: { size: "앞선 까닭" }, verdict, need: "", note: "", links });
  const voice = (judge: string, round: number, links: Record<string, number>, r = reasons("새 답")): Voice => ({ judge, round, opinion: opinion({ judge, links }), reasons: r, model: "m", by: "a", ms: 1 });
  const told = [voice("claude", 1, {}, reasons("첫 답")), voice("claude", 2, { old: 1 }, reasons("다시 본 답", { old: "거들었다" }))];
  const [a, b] = onlyHelps([opinion({ judge: "claude", links: { old: 1 } }), opinion({ judge: "gpt", links: { old: 2 } })], told, [voice("claude", 1, { old: 3, l: 3, m: 1 }, reasons("새 답", { old: "바뀐 까닭", l: "없었으면 안 됐다" })), voice("gemini", 1, { l: 2 })], ["l", "m"]);
  assert.deepEqual([a.opinion.links, b.opinion.links], [{ old: 1, l: 3, m: 1 }, { old: 2, l: 2, m: 0 }]);
  assert.deepEqual([a.reasons.verdict, a.reasons.links], ["다시 본 답", { old: "거들었다", l: "없었으면 안 됐다" }]);
  assert.deepEqual([b.reasons.verdict, b.model, b.by], ["", undefined, undefined]);
});
test("절반만 들어오면 절반만, 그다음 달에 나머지를 센다", () => {
  const item = judged(DEC, ledger());
  const dec = month([item], DEC, ledger());
  const jan = month([item], JAN, ledger({ paidPct: 50 }), dec.carry);
  const feb = month([item], "2027-02", ledger({ paidPct: 100 }), jan.carry);
  assert.ok(Math.abs(jan.items.i1.points - feb.items.i1.points) < 1e-9);
  assert.equal(month([item], "2027-03", ledger({ paidPct: 100 }), feb.carry).items.i1, undefined);
});
test("심사한 달 안에 들어온 입금은 그 달에 세고, 다음 달에 또 세지 않는다", () => {
  const item = judged(DEC, ledger());
  const dec = month([item], DEC, ledger({ paidPct: 100 }));
  assert.equal(dec.carry.i1.paid, 100);
  assert.equal(month([item], JAN, ledger({ paidPct: 100 }), dec.carry).items.i1, undefined);
});
test("움직인 것이 없는 지난달 성과는 이 달에 나오지 않고 심사하라고도 하지 않는다", () => {
  const item = judged(DEC, ledger());
  const dec = month([item], DEC, ledger());
  assert.equal(month([item], JAN, ledger(), dec.carry).items.i1, undefined);
  assert.deepEqual(ask(item, JAN, ledger()), {});
});
test("장부에서 일이 끝나면 다시 심사하지 않아도 수행 30까지 센다 — 같은 달이든 다음 달이든", () => {
  const item = judged(DEC, ledger());
  const whole = fullOf(item.months[DEC].verdict) / 0.5;
  const over = ledger({ done: true, settled: true, status: "완료" });
  near(month([item], DEC, over).items.i1.points, whole * 0.8);
  near(month([item], JAN, over, month([item], DEC, ledger()).carry).items.i1.points, whole * 0.3);
});

test("고쳐 놓고 올리지 않은 개편을 다음 달에 올려도, 전부터 쓰이던 제품의 단계가 오른 것으로 세지 않는다", () => {
  const first = judged(DEC, undefined, { type: "asset", stage: "made", stage0: "used", already: 80, size: 7 }, { type: "asset", money: undefined });
  const dec = month([first], DEC, undefined);
  assert.equal(dec.carry.i1.stage, 1);
  const next = opinion({ type: "asset", stage: "used", stage0: "used", already: 90, size: 7 });
  const item = { ...first, entries: [{ id: "e", month: JAN, at: 1, by: "a", text: "고친 것을 올렸습니다." }], months: { ...first.months, [JAN]: { ...first.months[DEC], opinions: [next] } } };
  const jan = month([item], JAN, undefined, dec.carry);
  assert.ok(Math.abs(jan.items.i1.points - jan.items.i1.full * 0.1) < 1e-9, `${jan.items.i1.points} / ${jan.items.i1.full}`);
});

test("이 달에 적은 일이 없는 성과는 다시 심사해도 새로 셀 것이 없다 — 자산도 운영도. 적었으면 센다", () => {
  for (const type of ["asset", "ops"] as const) {
    const first = judged(DEC, undefined, { type, stage: type === "ops" ? "done" : "used", size: 4 }, { type, money: undefined });
    const dec = month([first], DEC, undefined);
    assert.ok(dec.items.i1.points > 1, type);
    const again = (over: Partial<PerfItem>) => month([{ ...first, ...over, months: { ...first.months, [JAN]: { ...first.months[DEC], opinions: [opinion({ type, stage: type === "ops" ? "done" : "used", size: 4 })] } } }], JAN, undefined, dec.carry).items.i1.points;
    assert.equal(again({}), 0, `${type}: 이의만 달려 다시 심사한 것`);
    assert.ok(again({ entries: [{ id: "e", month: JAN, at: 1, by: "a", text: "새로 한 일입니다." }] }) > 1, type);
  }
});
test("맺었던 계약이 보류되면 협의로 되돌려 재고, 되살아나면 앞서 낸 판단 그대로 매출로 잰다", () => {
  const item = judged(DEC, ledger());
  const hold = ledger({ live: false, signed: false, status: "보류" });
  const at = (p: ProjectFact) => refresh([item], [], DEC, books(p), {})[0].months[DEC].verdict;
  assert.deepEqual([at(ledger()).type, at(hold).type, at(ledger()).type], ["sales", "scout", "sales"]);
  // 보류된 채로 심사했으면, 되살아났을 때 유형부터 다시 봐야 한다
  const paused = judged(DEC, hold);
  assert.deepEqual(ask(paused, DEC, hold), {});
  assert.deepEqual(ask(paused, DEC, ledger()), { dirty: true, moved: true });
  assert.deepEqual(ask(paused, JAN, ledger()), { dirty: true, moved: true });
});

test("협의로 심사한 일이 계약이 되면 같은 달이든 다음 달이든 다시 심사할 것으로 뜬다", () => {
  const open = ledger({ live: false, signed: false, status: "협의 중" });
  const item = judged(DEC, open, { type: "scout", stage: "sent" });
  assert.equal(ledgerMoved(item, DEC, open), false);
  assert.deepEqual(ask(item, DEC, ledger()), { dirty: true, moved: true });
  assert.deepEqual(ask(item, JAN, ledger()), { dirty: true, moved: true });
});
test("매달 받는 구독은 이 달 요금이 장부에 들어오면 다시 심사할 것으로 뜬다", () => {
  const fee = (paidPct: number) => ledger({ steady: true, slice: { supply: 1_000_000, paidPct } });
  const item = judged(DEC, fee(100));
  assert.equal(item.months[DEC].verdict.monthly, true);
  assert.deepEqual(ask(item, JAN, fee(0)), {});
  assert.deepEqual(ask(item, JAN, fee(100)), { dirty: true, moved: true });
});
test("끝난 구독의 마지막 요금이 늦게 들어오면 다시 심사하지 않고 입금 몫 20만 센다", () => {
  const fee = (paidPct: number, tail?: true) => ledger({ steady: true, slice: { supply: 1_000_000, paidPct, ...(tail ? { tail } : {}) } });
  const item = judged(DEC, fee(0));
  const dec = month([item], DEC, fee(0));
  assert.deepEqual(ask(item, JAN, fee(100, true)), {});
  near(month([item], JAN, fee(100, true), dec.carry).items.i1.points, dec.items.i1.points * (0.2 / 0.5));
});

test("심사한 뒤 내용을 고치면 다시 심사할 것으로, 그대로면 아니다", () => {
  const item = judged(DEC, ledger());
  assert.deepEqual(ask(item, DEC, ledger()), {});
  assert.deepEqual(ask({ ...item, summary: "계약하고 첫 영상을 냈습니다." }, DEC, ledger()), { dirty: true });
  assert.deepEqual(ask(bare(), DEC), { dirty: true });
});
test("지난달 성과에 이 달 일을 덧붙이면 이 달에 심사할 것으로 뜬다 — 입금만 이어 쓰던 것도", () => {
  const more = { entries: [{ id: "e", month: JAN, at: 1, by: "a", text: "영상 네 편을 냈습니다." }] };
  const item = { ...judged(DEC, ledger()), ...more };
  assert.deepEqual(ask(item, JAN, ledger()), { dirty: true });
  const paid = ledger({ paidPct: 100 });
  assert.deepEqual(ask(refresh([item], [], JAN, books(paid), {})[0], JAN, paid), { dirty: true });
});
test("12월을 확정하기 전에 1월 일을 덧붙이고 이어도 12월의 점수와 지문은 그대로고, 1월에만 심사할 것이 생긴다", () => {
  const bank = judged(DEC, undefined, { type: "asset", stage: "live", size: 5 }, { type: "asset", money: undefined, qty: [{ label: "문항", before: 0, after: 1000, unit: "개" }], confirms: { a: 1 } });
  const other = judged(DEC, undefined, { type: "asset", stage: "live" }, { id: "i2", root: "단어장", type: "asset", money: undefined });
  const text = "새 유형 문제 500개를 더 만들었습니다.";
  const w = appendAt(bank, JAN, { who: ["a"], text, qtyAfter: 1500, by: "a", now: 5, order: ["a"] });
  const more: PerfItem = { ...bank, ...w.body, at: w.at, past: w.past, entries: [{ id: "e", month: JAN, at: 5, by: "a", text, who: ["a"] }] };
  const link: PerfLink = { id: "l", from: "i2", to: "i1", how: "단어장에서 지문을 가져다 썼습니다.", month: JAN, createdAt: 1, createdBy: "a" };
  const look = (m: string, all: PerfItem[], links: PerfLink[]) => {
    const items = itemsAt(all, m);
    return { items, links: linksAt(links, m), projects: books() };
  };
  const [was, now] = [look(DEC, [bank, other], []), look(DEC, [more, other], [link])];
  assert.equal(inputHash(now.items[0], DEC, bondsOf("i1", now.items, now.links)), inputHash(was.items[0], DEC, bondsOf("i1", was.items, was.links)));
  assert.deepEqual(now.items.map((i) => pendingOf(i, DEC, now)), [{}, {}]);
  assert.deepEqual(settle({ month: DEC, execs: ["a"], ...now }), settle({ month: DEC, execs: ["a"], ...was }));
  const jan = look(JAN, [more, other], [link]);
  assert.deepEqual(jan.items.map((i) => pendingOf(i, JAN, jan)), [{ dirty: true }, {}]);
  assert.equal(itemAt(more, JAN).qty[0].before, 1000);
});
test("12월 내용을 고치면 12월만 다시 심사할 것으로 뜬다 — 1월 심사가 이미 끝났어도 12월 것은 12월 것으로", () => {
  const dec = judged(DEC, undefined, { type: "asset", stage: "live" }, { type: "asset", money: undefined });
  const w = appendAt(dec, JAN, { who: ["a"], text: "더 고쳤습니다.", by: "a", now: 5, order: ["a"] });
  const both: PerfItem = { ...dec, ...w.body, at: w.at, past: w.past, entries: [{ id: "e", month: JAN, at: 5, by: "a", text: "더 고쳤습니다.", who: ["a"] }] };
  const janItem = itemAt(both, JAN);
  both.months = { ...both.months, [JAN]: { ...dec.months[DEC], input: inputHash(janItem, JAN, { helpers: [], serves: [] }) } };
  const fixed = { ...both, ...(() => { const x = writeAt(both, DEC, { otherWho: undefined, baseline: "11월에는 없던 것입니다." }); return { ...x.body, at: x.at, past: x.past }; })() };
  const state = (m: string) => { const i = itemAt(fixed, m); return pendingOf(i, m, { items: [i], links: [], projects: books() }); };
  assert.deepEqual(state(DEC), { dirty: true });
  assert.deepEqual(state(JAN), { dirty: true }, "앞 달의 「전부터 있던 것」이 바뀌면 이어 온 1월 내용도 함께 바뀐다");
});
test("바로 심사하는 횟수를 다 쓰면 하루 뒤로 미뤄질 뿐, 막히지도 확정에서 빠지지도 않는다", () => {
  const item = { ...judged(DEC, ledger(), {}, {}, REJUDGE_LIMIT), summary: "또 고쳤습니다." };
  assert.deepEqual(ask(item, DEC, ledger()), { dirty: true, until: 1 + REJUDGE_REST_MS });
  assert.deepEqual(ask(item, DEC, ledger(), 1 + REJUDGE_REST_MS), { dirty: true });
  assert.deepEqual(ask({ ...judged(DEC, ledger(), {}, {}, REJUDGE_LIMIT - 1), summary: "또 고쳤습니다." }, DEC, ledger()), { dirty: true });
});
test("올린 쪽이 횟수를 다 써도 남의 이의 · 남이 이은 일 · 장부는 바로 심사를 받는다", () => {
  const used = judged(DEC, ledger({ live: false, signed: false }), { type: "scout", stage: "sent" }, {}, REJUDGE_LIMIT);
  const open = ledger({ live: false, signed: false });
  assert.deepEqual(ask({ ...used, objections: [note("b", DEC)] }, DEC, open), { dirty: true });
  assert.deepEqual(ask(used, DEC, ledger()), { dirty: true, moved: true });
  // 올린 사람이 스스로 단 이의는 고친 것과 같이 센다
  assert.deepEqual(ask({ ...used, objections: [note("a", DEC)] }, DEC, open), { dirty: true, until: 1 + REJUDGE_REST_MS });
  const other = bare({ id: "i2" });
  const tie = (by: string): PerfLink => ({ id: "l", from: "i2", to: "i1", how: "고객을 데려왔습니다.", createdAt: 1, createdBy: by });
  const tied = (by: string) => pendingOf(used, DEC, { items: [used, other], links: [tie(by)], projects: books(open) }, 2);
  assert.deepEqual([tied("b"), tied("a")], [{ dirty: true }, { dirty: true, until: 1 + REJUDGE_REST_MS }]);
});
test("이의는 등록한 본인이나 혼자 적힌 사람의 것만 올린 쪽 횟수로 센다 — 함께 한 사람의 이의는 막히지 않는다", () => {
  const people = [{ id: "a", did: "협상", claim: 60 }, { id: "b", did: "제작", claim: 40 }];
  const used = judged(DEC, ledger(), {}, { people }, REJUDGE_LIMIT);
  const by = (who: string, i = used) => ask({ ...i, objections: [note(who, DEC)] }, DEC, ledger());
  assert.deepEqual([by("a"), by("b"), by("c")], [{ dirty: true, until: 1 + REJUDGE_REST_MS }, { dirty: true }, { dirty: true }]);
  // 조사한 쪽이 올리고 한 사람만 적힌 성과에서는 그 사람이 올린 쪽이다
  const survey = judged(DEC, ledger(), {}, { createdBy: "survey" }, REJUDGE_LIMIT);
  assert.deepEqual([by("a", survey), by("b", survey)], [{ dirty: true, until: 1 + REJUDGE_REST_MS }, { dirty: true }]);
});
test("답하지 못한 심사가 있으면 그 심사만 다시 부르고, 세 번 부른 뒤에는 저절로 부르지 않는다", () => {
  const with2 = (asks: number, job?: PerfItem["job"]): PerfItem => {
    const i = judged(DEC, ledger());
    return { ...i, ...(job ? { job } : {}), months: { [DEC]: { ...i.months[DEC], missing: ["gpt"], asks } } };
  };
  assert.deepEqual([0, RETRY_LIMIT - 1, RETRY_LIMIT].map((n) => ask(with2(n), DEC, ledger())), [{ dirty: true, lack: true }, { dirty: true, lack: true }, {}]);
  assert.deepEqual(ask(with2(1, queued(DEC, 99)), DEC, ledger()), {}, "쉬었다 부르려고 줄에 서 있는 동안");
  assert.deepEqual(ask({ ...with2(1), summary: "고쳤습니다." }, DEC, ledger()), { dirty: true }, "내용이 바뀌었으면 셋을 다 부른다");
});
test("심사하는 도중에 바뀐 것은 끝난 뒤 다시 심사하고, 소식이 끊긴 심사는 끊긴 것으로 본다", () => {
  const now = Date.now();
  const busy = { ...queued(DEC), step: "judge" as const, run: "r1", updatedAt: now };
  const [row] = Object.entries(lineUp({ jobs: { [DEC]: busy } }, DEC));
  assert.deepEqual([row[0], row[1].run, row[1].again], [`jobs.${DEC}`, "r1", true]);
  assert.equal(isBusy(busy, now + LEASE_MS - 1), true);
  assert.equal(isBusy(busy, now + LEASE_MS), false);
  assert.equal(lineUp({ jobs: { [DEC]: { ...busy, updatedAt: now - LEASE_MS } } }, DEC)[`jobs.${DEC}`].step, "queued");
  // 12월을 심사하는 사이에 1월 일을 덧붙여도 12월 자리는 건드리지 않는다
  assert.deepEqual(Object.keys(lineUp({ jobs: { [DEC]: busy } }, JAN)), [`jobs.${JAN}`]);
});
test("규칙이 바뀌면 횟수와 상관없이 다시 심사한다", () => {
  const item = judged(DEC, ledger(), {}, {}, REJUDGE_LIMIT);
  item.months[DEC].rule = "옛 규칙";
  assert.deepEqual(ask(item, DEC, ledger()), { dirty: true });
});
test("감사 뒤에 새로 심사한 것이 있으면 감사가 남은 것이다", () => {
  const items = [judged(DEC, ledger())];
  assert.equal(auditDue(items, { status: "open" }, DEC), true);
  assert.equal(auditDue(items, { status: "open", auditSeq: 1 }, DEC), false);
  assert.equal(auditDue(items, { status: "closed" }, DEC), false);
  assert.deepEqual([[...freshSince(items, DEC)], [...freshSince(items, DEC, 1)]], [["i1"], []]);
  // 감사가 자료를 읽은 뒤에 저장된 심사는, 감사가 끝난 시각보다 앞서 저장됐어도 그 감사가 본 것이 아니다
  const saved = (id: string, seq: number) => { const i = judged(DEC, ledger(), {}, { id }); return { ...i, months: { [DEC]: { ...i.months[DEC], seq } } }; };
  const rows = [saved("앞", 4), saved("같음", 5), saved("뒤", 6)];
  assert.deepEqual([...freshSince(rows, DEC, 5)], ["뒤"]);
  assert.equal(auditDue(rows, { status: "open", auditSeq: 5 }, DEC), true);
  assert.equal(auditDue(rows.slice(0, 2), { status: "open", auditSeq: 5 }, DEC), false);
});
