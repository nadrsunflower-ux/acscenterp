// ============================================================
//  지난달까지 센 것이 이번 달에 움직였을 때의 계산 시험
//  지난 성과에 한 줄을 덧붙이거나 이의가 달렸다고 해서, 남의 점수나 감사의 지적이 달라지면 안 된다
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf, settle, verdictOf } from "./engine";
import type { CarriedItem, Facts, Flag, Opinion, PerfItem, Ruling } from "./model";
import { EXECS, M, POOLS, flag, link, make, near, rate, run, say } from "./testkit";

const [JAN, FEB] = ["2027-01", "2027-02"];
type Make = NonNullable<Parameters<typeof make>[0]>;
type Carry = Record<string, CarriedItem>;
/** 그 달에 새로 올린 성과 */
const at = (month: string, i: PerfItem): PerfItem => ({ ...i, month, months: { [month]: i.months[M] } });
/** 지난 성과에 이 달 판단을 얹는다 */
const next = (month: string, i: PerfItem, carry: Carry, o: Partial<Opinion>, facts: Facts = {}, over: Partial<PerfItem> = {}): PerfItem => {
  const item = { ...i, ...over };
  const v = verdictOf(item, [say({ biz: item.biz, type: item.type, ...o })], { prev: carry[i.id], ...facts }, []);
  return { ...item, months: { ...i.months, [month]: { ...i.months[M], verdict: v } } };
};
const settled = (month: string, items: PerfItem[], carry: Carry, flags: Flag[] = []) => settle({ month, execs: EXECS, items, links: [], carry, doc: { pools: POOLS, flags } });
/** 이 달에 더한 일은 없고 이의에만 답한 판단 */
const answered: Partial<Opinion> = { stage0: "used", already: 100, ratings: rate(1), grade: "C", counted: false };

// ---- 감사가 「쪼개 올림」 으로 짚은 것 ------------------------------------------
const bank = () => make({ id: "old", root: "문제은행", say: { size: 6 } });
test("지난 성과에 한 줄을 덧붙이거나 이의가 달려도, 감사가 짚은 쪼개 올림의 바닥은 그대로다", () => {
  const old = bank();
  const { carry } = run([old]);
  const small = Array.from({ length: 10 }, (_, k) => at(JAN, make({ id: `n${k}`, root: `새 이름 ${k}`, say: { size: 1 } })));
  const large = [at(JAN, make({ id: "n0", root: "새 이름", say: { size: 6 } }))];
  for (const fresh of [small, large]) {
    const flags = [flag("split", ["old", ...fresh.map((i) => i.id)])];
    const caught = (o: PerfItem) => settled(JAN, [o, ...fresh], carry, flags);
    const still = caught(old);
    const all = fresh.map((i) => still.items[i.id].points);
    assert.ok(all.reduce((n, x) => n + x, 0) < settled(JAN, [old, ...fresh], carry).people.a.points * 0.5, "바닥을 깔아야 이 시험이 뜻이 있다");
    for (const o of [{ stage0: "used", already: 99 }, answered] as Partial<Opinion>[]) {
      const s = caught(next(JAN, old, carry, { size: 6, ...o }));
      // 덧붙인 것이 있으면 이어 온 줄과 함께 재므로 합계가 조금 늘 수는 있어도, 처음부터 다시 세지는 않는다
      fresh.forEach((i, n) => assert.ok(s.items[i.id].points <= all[n] + 1e-9, `${i.id}: ${all[n]} → ${s.items[i.id].points}`));
      const [was, is] = [still.people.a.points, s.people.a.points];
      assert.ok(is >= was - 1e-9 && is < was + 0.1, `${was} → ${is}`);
    }
  }
});
test("감사가 짚지 않은 같은 이름의 새 일은 바닥에 눌리지 않는다", () => {
  const old = bank();
  const { carry } = run([old]);
  const again = at(JAN, make({ id: "again", root: "문제은행", say: { size: 6 } }));
  const feature = at(JAN, make({ id: "feature", root: "문제은행", who: { b: 100 }, say: { size: 3, stage: "live" } }));
  for (const o of [old, next(JAN, old, carry, { size: 6, ...answered })]) {
    const [free, caught] = [[], [flag("split", ["old", "again"])]].map((flags) => settled(JAN, [o, again, feature], carry, flags));
    assert.ok(caught.items.again.points < free.items.again.points * 0.5);
    // 짚힌 것이 줄어든 만큼 함께 잰 새 일의 몫은 오히려 늘어난다
    assert.ok(caught.items.feature.points > free.items.feature.points, `${free.items.feature.points} → ${caught.items.feature.points}`);
  }
});
test("새 기능만 더했거나 이의에만 답한 달을 지나도, 그때까지 만든 것의 크기는 줄지 않는다", () => {
  const old = bank();
  const dec = run([old]);
  const flags = [flag("split", ["old", "copy"])];
  const copy = at(FEB, make({ id: "copy", root: "새 이름", say: { size: 6 } }));
  const quiet = settled(FEB, [old, copy], dec.carry, flags).items.copy.points;
  const feature: Partial<Opinion> = { size: 1, stage: "live", stage0: "none", already: 0 };
  for (const [o, least] of [[feature, quiet * 0.9], [{ size: 6, ...answered }, quiet - 1e-9]] as const) {
    const jan = settled(JAN, [next(JAN, old, dec.carry, o)], dec.carry);
    assert.ok(jan.carry.old.full >= dec.carry.old.full, `${dec.carry.old.full} → ${jan.carry.old.full}`);
    const feb = settled(FEB, [old, copy], jan.carry, flags).items.copy.points;
    assert.ok(feb <= quiet + 1e-9 && feb >= least, `${quiet} → ${feb}`);
  }
});

// ---- 제안과 계약 --------------------------------------------------------
const deal = (id: string, amount: number, p: Make = {}) =>
  make({ id, type: "sales", biz: "studio", root: "고객", money: { amount, projectId: `P${id}` }, ...p, say: { stage: "won", deliver: 100, paid: 100, keep: 100, ...p.say }, facts: { amount, signed: true, paidPct: 100, ...p.facts } });
const pitch = (id: string, p: Make = {}) => make({ id, type: "scout", biz: "studio", root: "고객", ...p, say: { stage: "sent", size: 4, ...p.say } });
test("제안이 스스로 계약이 된 달에는 그 계약에서만 뺀다 — 같은 고객의 다른 계약은 온전히 센다", () => {
  const p = pitch("p");
  const dec = run([p]);
  assert.ok(dec.items.p.points > 2);
  const won: Partial<Opinion> = { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100 };
  const mine = next(JAN, p, dec.carry, won, { amount: 6e6, signed: true, paidPct: 100 }, { type: "sales", money: { amount: 6e6, projectId: "PA" } });
  for (const [amount, say, facts] of [[12e6, {}, {}], [30e6, { deliver: 0, paid: 0 }, { paidPct: 0 }]] as const) {
    const other = at(JAN, deal("b", amount, { who: { b: 100 }, say, facts }));
    const alone = settled(JAN, [at(JAN, deal("b", amount, { root: "다른 고객", who: { b: 100 }, say, facts }))], {}).people.b.points;
    const s = settled(JAN, [mine, other], dec.carry);
    near(s.people.b.points, alone);
    near(s.people.a.points, settled(JAN, [mine], dec.carry).people.a.points);
    // 어느 것을 먼저 읽어도 다음 달로 넘기는 값까지 같다
    const back = settled(JAN, [other, mine], dec.carry);
    assert.deepEqual(back.carry, s.carry);
    assert.deepEqual(back.people, s.people);
  }
});
test("겹침으로 이번 달 몫이 빠진 제안도, 지난달에 센 만큼은 다음 계약에서 뺀다", () => {
  const [p, q] = [pitch("p", { say: { size: 3 } }), pitch("q", { root: "다른 고객", say: { size: 5 } })];
  const dec = run([p, q]);
  const more: Partial<Opinion> = { stage: "won", size: 5, stage0: "sent", already: 60 };
  const jan = settled(JAN, [next(JAN, p, dec.carry, more), next(JAN, q, dec.carry, more)], dec.carry, [flag("duplicate", ["p", "q"])]);
  const [lost, kept] = jan.items.p.droppedFor ? ["p", "q"] : ["q", "p"];
  assert.equal(jan.items[lost].droppedFor, kept);
  near(jan.carry[lost].open!, dec.items[lost].points);
  const sale = at(FEB, deal("s", 12e6, { root: lost === "p" ? "고객" : "다른 고객" }));
  const feb = settled(FEB, [sale], jan.carry);
  near(feb.items.s.points, feb.items.s.full - Math.min(dec.items[lost].points, feb.items.s.full / 2));
});

// ---- 0배로 정한 달 -------------------------------------------------------
test("0배로 정한 달의 몫은 다음 달 남의 바닥에 깔리지 않고, 그 성과가 다시 세지도 않는다", () => {
  const signed = deal("x", 12e6, { say: { deliver: 0, paid: 0 }, facts: { paidPct: 0 } });
  const dec = run([signed]);
  const full: Partial<Opinion> = { stage: "won", deliver: 100, paid: 100, keep: 100, stage0: "won", deliver0: 0, paid0: 0 };
  const facts = { amount: 12e6, signed: true, paidPct: 100 };
  const all = Object.fromEntries(EXECS.map((e) => [e, 1]));
  const zero: Ruling = { id: "z", month: JAN, at: 1, by: "a", factor: 0, reason: "", approvals: all };
  const paid = next(JAN, signed, dec.carry, full, facts);
  const jan = settled(JAN, [{ ...paid, rulings: [zero] }], dec.carry);
  near(jan.people.a.points, 0);
  const film = at(FEB, make({ id: "w", root: "고객", biz: "studio", who: { b: 100 }, say: { size: 4, stage: "live" } }));
  const quiet = settled(FEB, [signed, film], dec.carry).people.b.points;
  assert.ok(quiet > 0.5);
  near(settled(FEB, [film], jan.carry).people.b.points, quiet);
  // 그 성과 자신은 0배로 뺀 몫까지 센 것으로 본다
  const again = { ...paid, months: { ...paid.months, [FEB]: next(FEB, signed, jan.carry, full, facts).months[FEB] } };
  near(settled(FEB, [again], jan.carry).people.a.points, 0);
});

// ---- 장부에 없는 절감 ------------------------------------------------------
const saving = (id: string, p: Make = {}) => make({ id, type: "cost", biz: "etc", root: "택배비", ...p, say: { stage: "steady", keep: 100, ...p.say }, facts: { amount: 6e6, ...p.facts } });
test("같은 이름의 절감은 앞의 것이 이번 달에 움직였든 아니든 바닥에 깔고, 이어 온 절감에는 남의 것을 깔지 않는다", () => {
  const c1 = saving("c1");
  const dec = run([c1]);
  const c2 = at(JAN, saving("c2", { who: { b: 100 } }));
  const still = settled(JAN, [c1, c2], dec.carry).people.b.points;
  near(still, dec.items.c1.full * (Math.SQRT2 - 1));
  const moved = next(JAN, c1, dec.carry, { stage: "steady", keep: 100, stage0: "steady", already: 100 }, { amount: 6e6 });
  near(settled(JAN, [moved, c2], dec.carry).people.b.points, still);
  // 남이 같은 이름으로 올린 달을 지나도 내 절감이 나아간 몫은 그대로다
  const first = saving("c1", { say: { stage: "first" } });
  const start = run([first]);
  const grown = (carry: Carry) => settled(FEB, [next(FEB, first, carry, { stage: "steady", keep: 100, stage0: "first" }, { amount: 6e6 })], carry).people.a.points;
  assert.ok(grown(start.carry) > 1);
  near(grown(settled(JAN, [first, c2], start.carry).carry), grown(start.carry));
});

// ---- 이어진 일 ----------------------------------------------------------
test("「확인 안 됨」 으로 매긴 옛 연결은 거꾸로 이은 진짜 도움을 막지 않는다", () => {
  const items = (links: Record<string, number>) => [make({ id: "x", who: { a: 100 }, say: { links: Object.fromEntries(Object.entries(links).filter(([k]) => k.endsWith(">x"))) } }), make({ id: "y", who: { b: 100 }, say: { links: Object.fromEntries(Object.entries(links).filter(([k]) => k.endsWith(">y"))) } })];
  const once = run(items({ "x>y": 3 }), { links: [link("x", "y", 2)] });
  assert.ok(once.items.x.received > 0);
  const both = run(items({ "y>x": 0, "x>y": 3 }), { links: [link("y", "x", 1), link("x", "y", 2)] });
  assert.deepEqual(both.people, once.people);
  // 둘 다 진짜라고 보면 먼저 이은 것이 남는다
  const real = run(items({ "y>x": 1, "x>y": 3 }), { links: [link("y", "x", 1), link("x", "y", 2)] });
  assert.deepEqual(real.flows.map((f) => f.link), ["y>x"]);
});
