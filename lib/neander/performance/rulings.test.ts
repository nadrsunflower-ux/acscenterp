// ============================================================
//  사람이 정한 것의 계산 시험 — 0배로 뺀 성과 · 다음 달로 이어지는 조정 · 두 번 이은 일
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { rulingOf, settle } from "./engine";
import type { PerfItem, PerfLink, Ruling } from "./model";
import { BIZ, TYPES, TYPE_RULE } from "./rules";
import { EXECS, M, dice, flag, link, make, near, pts, run } from "./testkit";

const JAN = "2027-01";
const all = Object.fromEntries(EXECS.map((e) => [e, 1]));
const rule = (factor: number, p: Partial<Ruling> = {}): Ruling => ({ id: `x${factor}`, month: M, at: 1, by: "a", factor, reason: "", approvals: all, ...p });
const zero = (i: PerfItem): PerfItem => ({ ...i, rulings: [rule(0)] });
const gone = (i: PerfItem): PerfItem => ({ ...i, void: { at: 1, by: "a", reason: "" } });

test("0배로 정한 성과와 이름이 같던 성과는 혼자 올린 것과 똑같이 센다", () => {
  const mine = make({ id: "mine", root: "앱", who: { a: 100 } });
  const other = make({ id: "other", root: "앱", who: { b: 100 } });
  assert.ok(pts([mine, other], "a") < pts([mine], "a"), "함께 재면 저마다 조금씩 줄어야 이 시험이 뜻이 있다");
  near(pts([mine, zero(other)], "a"), pts([mine], "a"));
  assert.equal(pts([mine, zero(other)], "b"), 0);
});
test("겹친다고 한 둘 가운데 큰 쪽을 0배로 정하면 작은 쪽이 다시 살아난다", () => {
  const big = make({ id: "big", say: { size: 6 } });
  const small = make({ id: "small", who: { b: 100 }, say: { size: 3 } });
  const doc = { flags: [flag("duplicate", ["big", "small"])], pools: {} as never };
  assert.equal(run([big, small], { doc }).items.small.droppedFor, "big");
  near(run([zero(big), small], { doc }).people.b.points, pts([small], "b"));
});
test("0배로 정한 성과에서는 이어진 일로 옮겨 갈 점수도, 받을 점수도 없다", () => {
  const goal = make({ id: "goal", say: { links: { "help>goal": 3 } } });
  const help = make({ id: "help", who: { b: 100 } });
  const links = [link("help", "goal")];
  assert.ok(run([goal, help], { links }).items.help.received > 0);
  near(run([zero(goal), help], { links }).people.b.points, pts([help], "b"));
  near(run([goal, zero(help)], { links }).people.a.points, pts([goal], "a"));
});
test("무작위 600판: 0배로 정한 것과 뺀 것은 네 사람의 점수와 금액이 똑같다", () => {
  const rnd = dice(77);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  for (let t = 0; t < 600; t++) {
    const ids = Array.from({ length: 2 + Math.floor(rnd() * 6) }, (_, k) => `z${t}_${k}`);
    const links = ids.flatMap((id, k) => (rnd() < 0.6 ? [link(pick(ids), id, k)] : [])).filter((l) => l.from !== l.to);
    const items = ids.map((id) => {
      const type = pick(TYPES);
      return make({
        id, root: pick(["p", "q", id]), biz: pick(BIZ.slice(0, 2)), type, who: { [pick(EXECS)]: 100 },
        say: { stage: pick(TYPE_RULE[type].stages).key, already: Math.floor(rnd() * 100), size: Math.floor(rnd() * 8), links: Object.fromEntries(links.filter((l) => l.to === id).map((l) => [l.id, Math.floor(rnd() * 4)])) },
        facts: rnd() < 0.5 ? { amount: Math.round(rnd() * 3e7) } : {}, ...(rnd() < 0.3 ? { money: { amount: 0, projectId: pick(["P", "Q"]) } } : {}),
      });
    });
    const flags = rnd() < 0.5 ? [flag(pick(["split", "duplicate"] as const), [pick(ids), pick(ids), pick(ids)])] : [];
    const at = Math.floor(rnd() * ids.length);
    const look = (f: (i: PerfItem) => PerfItem) => run(items.map((i, k) => (k === at ? f(i) : i)), { links, doc: { flags, pools: {} as never } });
    const [ruled, voided] = [look(zero), look(gone)];
    assert.deepEqual(ruled.people, voided.people, `${t}판`);
    assert.deepEqual(ruled.biz, voided.biz, `${t}판`);
    assert.equal(ruled.items[ids[at]].points, 0);
  }
});

test("조정은 새로 심사하지 않은 다음 달로 이어지고, 새로 심사하면 새로 정한다", () => {
  const dec = { ...make({ id: "i" }), rulings: [rule(1.5)] };
  const at = (i: PerfItem, month = JAN) => rulingOf(i, month, EXECS)?.factor;
  assert.equal(at(dec, M), 1.5);
  assert.equal(at(dec), 1.5, "아직 심사하지 않은 다음 달");
  assert.equal(at({ ...dec, months: { ...dec.months, [JAN]: { ...dec.months[M], from: M } } }), 1.5, "입금만 이어 쓴 다음 달");
  const again = { ...dec, months: { ...dec.months, [JAN]: dec.months[M] } };
  assert.equal(at(again), undefined, "새로 심사한 다음 달");
  assert.equal(at({ ...again, rulings: [...dec.rulings, rule(0.5, { month: JAN })] }), 0.5);
  assert.equal(at({ ...dec, rulings: [rule(1.5, { approvals: { a: 1, b: 1, c: 1 } })] }, M), undefined, "세 사람만 찬성했다");
  assert.equal(at({ ...dec, rulings: [rule(1.5, { at: 9 }), rule(0.7, { at: 3 })] }, M), 1.5, "나중에 정한 것이 남는다");
});
test("0배로 정한 계약에 다음 달 입금이 찍혀도 되살아나지 않는다", () => {
  const sale = make({ id: "s", type: "sales", facts: { amount: 3e6, signed: true, paidPct: 0 }, say: { stage: "won" } });
  const paid = make({ id: "s", type: "sales", facts: { amount: 3e6, signed: true, paidPct: 100 }, say: { stage: "won" } }).months[M].verdict;
  const jan = (i: PerfItem) => settle({ month: JAN, execs: EXECS, items: [{ ...i, months: { ...i.months, [JAN]: { ...i.months[M], verdict: paid, from: M } } }], links: [], carry: run([i]).carry });
  assert.ok(jan(sale).people.a.points > 0, "조정하지 않았으면 입금 몫을 센다");
  assert.equal(jan(zero(sale)).people.a.points, 0);
});

test("같은 두 성과를 여러 번 이어도 가장 센 것 하나만 센다", () => {
  const tie = (id: string, n: number): PerfLink => ({ ...link("help", "goal", n), id });
  const goal = make({ id: "goal", say: { links: { one: 1, two: 3, three: 3 } } });
  const help = make({ id: "help", who: { b: 100 } });
  const once = run([goal, help], { links: [tie("two", 1)] });
  const many = run([goal, help], { links: [tie("one", 0), tie("two", 1), tie("three", 2)] });
  near(many.people.b.points, once.people.b.points);
  assert.equal(many.flows.length, 1);
  assert.equal(many.flows[0].link, "two");
});
