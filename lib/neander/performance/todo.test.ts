// ============================================================
//  내가 확인할 것 · 답할 것 · 아직 보지 않은 것의 시험
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { appendAt, bodyPrint, itemAt } from "./content";
import type { PerfItem } from "./model";
import { M, make } from "./testkit";
import { askLeft, askedOf, hasSeen, isGoing, isHere, isMine, toConfirm, toSee, wasDropped } from "./todo";

const JAN = "2027-01";
const EXECS = [["a", "가나다"], ["b", "라마바"], ["c", "사아자"]].map(([id, name]) => ({ id, name, color: "#000000" }));

test("내 이름이 있고 아직 확인하지 않은 것만 확인할 것이다", () => {
  const i = make({ who: { a: 60, b: 40 }, confirms: { a: 1 } });
  assert.deepEqual(["a", "b", "c"].map((me) => toConfirm(i, me, M)), [false, true, false]);
  assert.equal(toConfirm({ ...i, void: { at: 1, by: "a", reason: "" } }, "b", M), false);
});
test("다음 달 화면에서는 지난달에 적은 것을 확인하라고 하지 않는다", () => {
  const i = make({ who: { a: 60, b: 40 } });
  assert.equal(isHere(itemAt(i, JAN), JAN), false);
  assert.equal(toConfirm(itemAt(i, JAN), "b", JAN), false);
  const w = appendAt(i, JAN, { who: ["a", "b"], text: "더 만들었습니다.", by: "a", now: 1, order: ["a", "b"] });
  const more: PerfItem = { ...i, ...w.body, at: w.at, past: w.past };
  assert.equal(toConfirm(itemAt(more, JAN), "b", JAN), true);
});
test("물음은 함께 한 사람과 이름이 나온 사람에게 가고, 답한 사람부터 빠진다", () => {
  const i = make({ who: { a: 100 }, ask: "라마바 님이 설치하러 간 날이 언제인가요?" });
  assert.deepEqual(askedOf(i, EXECS), ["a", "b"]);
  assert.deepEqual(askLeft({ ...i, answered: { a: 1 } }, EXECS), ["b"]);
  assert.deepEqual(askedOf({ ...i, void: { at: 1, by: "a", reason: "" } }, EXECS), []);
  assert.deepEqual(askedOf(make(), EXECS), []);
});
test("남이 혼자 적은 것은 볼 것이고, 본 뒤에 고치면 다시 볼 것이 된다", () => {
  const i = make({ who: { a: 100 } });
  assert.deepEqual(["a", "b"].map((me) => toSee(i, me, M)), [false, true]);
  assert.equal(toSee(make({ who: { a: 50, b: 50 } }), "c", M), false, "둘이 한 것은 서로 확인한다");
  const seen = { ...i, seen: { b: { at: 1, print: bodyPrint(i) } } };
  assert.equal(toSee(seen, "b", M), false);
  const fixed = { ...seen, summary: "더 크게 고쳐 적었습니다." };
  assert.deepEqual([hasSeen(fixed, "b"), toSee(fixed, "b", M)], [false, true]);
});
test("앞 달에 맺은 내 계약에 할 일이 남았으면 이 달 일을 적으라고 알린다 — 다 했거나 이미 적었으면 알리지 않는다", () => {
  const deal = (deliver: number, more: Partial<PerfItem> = {}) => itemAt(make({ who: { a: 100 }, say: { type: "sales", biz: "exp", stage: "won", deliver, paid: 50 }, money: { amount: 4_000_000 }, facts: { amount: 4_000_000 }, ...more }), JAN);
  const half = deal(40);
  assert.deepEqual(["a", "b"].map((me) => isGoing(half, me, JAN)), [true, false]);
  assert.equal(isGoing(half, "a", JAN, true), false, "장부에서 끝난 계약");
  assert.equal(isGoing(deal(100), "a", JAN), false);
  assert.equal(isGoing(itemAt(make({ who: { a: 100 } }), JAN), "a", JAN), false, "계약이 아닌 것");
  const base = make({ who: { a: 100 }, say: { type: "sales", biz: "exp", stage: "won", deliver: 40 }, facts: { amount: 4_000_000 } });
  const w = appendAt(base, JAN, { who: ["a"], text: "이틀 운영했습니다.", by: "a", now: 1, order: ["a", "b"] });
  assert.equal(isGoing(itemAt({ ...base, ...w.body, at: w.at, past: w.past }, JAN), "a", JAN), false, "이 달 일을 이미 적은 것");
  assert.equal(isGoing(base, "a", M), false, "맺은 달에는 알리지 않는다");
});
test("고칠 수 있는 사람은 함께 한 사람과 등록한 사람이다", () => {
  const i = make({ who: { a: 100 }, createdBy: "b" });
  assert.deepEqual(["a", "b", "c"].map((me) => isMine(i, me)), [true, true, false]);
});
test("올린 사람이 뺀 이름은 본인에게 알린다 — 다시 들어오면 사라진다", () => {
  const i = make({ who: { a: 100 }, dropped: { b: { at: 1, by: "a", did: "설치" } } });
  assert.deepEqual(["b", "c"].map((me) => wasDropped(i, me, M)), [true, false]);
  assert.equal(wasDropped({ ...i, people: [...i.people, { id: "b", did: "설치", claim: 0 }] }, "b", M), false);
});
