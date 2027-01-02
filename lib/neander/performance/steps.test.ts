// ============================================================
//  점수 설명의 시험 — 한 칸씩 늘어놓은 계산이 정산의 점수와 똑같이 끝나는가
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import type { PerfItem } from "./model";
import type { Settlement } from "./engine";
import { moneyOf, moneyThrough, monthName, num, stepsOf, won } from "./steps";
import { EXECS, M, POOLS, flag, link, make, near, run } from "./testkit";

const told = (i: PerfItem, s: Settlement) => stepsOf(i.months[M].verdict, s.items[i.id], { m: monthName(M), nameOf: (id) => id, whoOf: (id) => id, booked: !!i.money?.projectId, counted: () => false });
const last = (i: PerfItem, s: Settlement) => told(i, s).filter((x) => x.label === "12월 점수").pop()!.after;

test("크기에서 시작해 12월 점수로 끝나고, 칸마다 앞 칸에서 이어진다", () => {
  const items = [
    make({ id: "전부터 있던 것", say: { already: 40 } }), make({ id: "묶음 하나", root: "같은 묶음", say: { size: 4 } }), make({ id: "묶음 둘", root: "같은 묶음", say: { size: 3 }, who: { a: 50, b: 50 } }),
    make({ id: "깎인 것", say: { size: 6 } }), make({ id: "운영", type: "ops", say: { type: "ops", stage: "month", size: 2 }, who: { b: 100 } }),
  ];
  const s = run(items, { doc: { pools: POOLS, flags: [flag("exaggerated", ["깎인 것"], 0.3)] } });
  for (const i of items) {
    const steps = told(i, s);
    near(steps[0].after, i.months[M].verdict.size);
    near(last(i, s), s.items[i.id].points);
    assert.ok(steps.every((x) => Number.isFinite(x.after) && x.after >= -1e-9), i.id);
  }
  assert.ok(told(items[0], s).some((x) => x.label === "12월 새 몫"), "전부터 있던 만큼 뺀 칸이 있다");
  assert.ok(told(items[1], s).some((x) => x.label === "한 번에 재기"), "묶어서 잰 칸이 있다");
  assert.ok(told(items[3], s).some((x) => x.label === "감사" && x.op === "− 30%"), "감사가 깎은 칸이 있다");
});
test("겹쳐서 뺀 성과는 어느 것과 겹쳤는지 말하고 0점으로 끝난다", () => {
  const items = [make({ id: "큰 것", say: { size: 6 } }), make({ id: "작은 것", say: { size: 2 } })];
  const s = run(items, { doc: { pools: POOLS, flags: [flag("duplicate", ["큰 것", "작은 것"])] } });
  const end = told(items[1], s).pop()!;
  assert.deepEqual([end.label, end.after], ["겹침", 0]);
  assert.match(end.note, /「큰 것」과 같은 일로 봤습니다/);
});
test("도운 일로 보낸 점수와 이어받은 점수가 양쪽 설명에 같은 값으로 나온다", () => {
  const items = [make({ id: "도움", say: { size: 3 }, who: { b: 100 } }), make({ id: "결과", biz: "studio", say: { biz: "studio", size: 7, links: { "도움>결과": 3 } } })];
  const s = run(items, { links: [link("도움", "결과")] });
  const sent = told(items[1], s).find((x) => x.label === "도운 일로 보냄");
  const got = told(items[0], s).find((x) => x.label === "이어받음");
  assert.ok(sent && got, "보낸 칸과 받은 칸이 모두 있다");
  assert.equal(sent.op!.slice(2), got.op!.slice(2));
});
test("성과를 거쳐 나뉜 돈을 모두 더하면 네 사람이 받는 돈과 1원도 다르지 않다", () => {
  const items = [make({ id: "가", who: { a: 60, b: 40 } }), make({ id: "나", biz: "edu", say: { biz: "edu" }, who: { c: 100 } }), make({ id: "다", biz: "etc", say: { biz: "etc", size: 2 }, who: { a: 10, d: 90 } })];
  const s = run(items);
  const all = items.reduce((n, i) => n + moneyThrough(i.id, s).total, 0);
  assert.equal(all, EXECS.reduce((n, e) => n + s.people[e].won, 0));
  EXECS.forEach((e) => assert.equal(moneyOf(s, items, e), s.people[e].won));
  assert.equal(moneyThrough("가", s).by.a + moneyThrough("가", s).by.b, moneyOf(s, [items[0]]));
});
test("작은 점수가 0으로 보이지 않는다", () => {
  assert.deepEqual([num(0), num(0.05), num(0.5), num(12.345), won(1234.5)], ["0.00", "0.050", "0.50", "12.35", "1,235원"]);
});
