// ============================================================
//  달을 넘길 때의 계산 시험 — 매달 받는 구독 · 말로 받은 약속 · 계속 도와주는 일
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { settle, verdictOf } from "./engine";
import type { Facts, Opinion, PerfItem } from "./model";
import { NO_MONEY_CAP } from "./rules";
import { EXECS, M, make, near, pts, run, say } from "./testkit";

// ---- 매달 받는 구독 · 말로 받은 약속 ----------------------------------
const month1: Facts = { amount: 1_500_000, signed: true, paidPct: 100, monthly: true };
const asBefore: Partial<Opinion> = { type: "sales", stage: "won", deliver: 100, stage0: "won", deliver0: 100, paid0: 100, already: 50 };
test("구독 두 번째 달은 지난달에도 계약이 있었다고 0점이 되지 않는다", () => {
  const sub = make({ say: asBefore, facts: month1 });
  const oneOff = make({ say: { ...asBefore, stage0: "none", deliver0: 0, paid0: 0, already: 0 }, facts: { amount: 1_500_000, signed: true, paidPct: 100 } });
  near(pts([sub], "a"), pts([oneOff], "a"));
  assert.ok(pts([sub], "a") > 1);
  assert.equal(sub.months[M].verdict.monthly, true);
});
test("구독은 달마다 그 달 요금만큼 다시 센다 — 지난달에 인정한 점수가 지우지 않는다", () => {
  const sub = make({ id: "sub", say: asBefore, facts: month1 });
  const first = run([sub]);
  assert.equal(first.carry.sub, undefined);
  near(pts([sub], "a", { carry: { sub: { root: "sub", type: "sales", full: 9, stage: 1 } } }), first.people.a.points);
});
test("한 번에 받은 계약은 다음 달에 해낸 만큼만 더해진다", () => {
  const big: Facts = { amount: 12_000_000, signed: true, paidPct: 100 };
  const dec = run([make({ id: "big", say: { type: "sales", stage: "won", deliver: 0 }, facts: big })]);
  const jan = run([make({ id: "big", say: { type: "sales", stage: "won", deliver: 33 }, facts: { ...big, prev: dec.carry.big } })], { carry: dec.carry });
  assert.ok(jan.people.a.points > 0 && jan.people.a.points < dec.people.a.points * 0.2, `${jan.people.a.points} / ${dec.people.a.points}`);
});
test("구독 표시는 매출로 본 성과에만 듣는다", () => {
  const free = make({ say: { type: "trust", stage: "worked", stage0: "worked", already: 100 }, facts: month1 });
  assert.equal(pts([free], "a"), 0);
});
test("투자 약속은 금액이 커도 상대 쪽 문서가 있어야 금액대로 잰다 — 계약했다고 적어도 우리 메모뿐이면 천장에 걸린다", () => {
  const sizeAt = (stage: string, grade: Opinion["grade"]) => make({ say: { type: "fund", stage, grade, keep: 30 }, facts: { amount: 100_000_000 } }).months[M].verdict;
  assert.equal(sizeAt("promise", "B").size, NO_MONEY_CAP);
  assert.equal(sizeAt("promise", "B").capped, true);
  assert.ok(sizeAt("promise", "A").size > 9);
  assert.ok(sizeAt("contract", "A").size > 9);
  assert.equal(sizeAt("contract", "B").size, NO_MONEY_CAP);
  assert.equal(sizeAt("contract", "C").size, NO_MONEY_CAP);
});

// ---- 관계(돈을 받지 않고 도운 일) — 달마다 해 준 만큼 -------------------
const JAN = "2027-01";
/** 1월 판단을 얹어 1월을 셈한다 */
const january = (i: PerfItem, o: Partial<Opinion>, dec: ReturnType<typeof run>, facts: Facts = {}) => {
  const verdict = verdictOf(i, [say({ type: "trust", biz: i.biz, ...o })], { prev: dec.carry[i.id], ...facts }, []);
  const next = { ...i, months: { ...i.months, [JAN]: { ...(i.months[M] ?? Object.values(i.months)[0]), verdict } } };
  return settle({ month: JAN, execs: EXECS, items: [next], links: [], carry: dec.carry });
};
test("도움을 또 주면 하던 성과에 덧붙이든 새로 올리든 그 달에 해 준 만큼 똑같이 센다", () => {
  const help = make({ id: "help", type: "trust", biz: "studio", root: "대행 도움", say: { stage: "gave", size: 3 } });
  const dec = run([help]);
  const added = january(help, { stage: "gave", stage0: "none", already: 0, size: 3 }, dec);
  near(added.people.a.points, dec.people.a.points);
  const anew = { ...make({ id: "again", type: "trust", biz: "studio", root: "대행 도움", say: { stage: "gave", size: 3 } }) };
  near(january(anew, { stage: "gave", stage0: "none", already: 0, size: 3 }, dec).people.a.points, added.people.a.points);
});
test("전에 준 도움이 소개나 계약으로 이어지면 단계가 오른 만큼만 더 세고, 그다음 달에 또 받지는 못한다", () => {
  const help = make({ id: "help", type: "trust", biz: "studio", say: { stage: "gave", size: 3 } });
  const dec = run([help]);
  const grew: Partial<Opinion> = { stage: "worked", stage0: "gave", already: 100, size: 3 };
  const jan = january(help, grew, dec);
  near(jan.people.a.points, dec.people.a.points);
  near(january(help, grew, jan).people.a.points, 0);
});
test("관계는 심사가 수로 재자고 해도 전부터 있던 수로 또 빼지 않는다", () => {
  const help = make({ type: "trust", biz: "studio", say: { stage: "gave", counted: true }, facts: { qty: [{ label: "보고서", before: 3, after: 8, unit: "개" }] } });
  assert.equal(help.months[M].verdict.already, 0);
});
