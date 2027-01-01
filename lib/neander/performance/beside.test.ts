// ============================================================
//  같은 이름의 계약 곁에서 — 계약과 따로 재는 일(관계 · 다음 제안)과, 여러 달에 걸친 계약
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf, settle } from "./engine";
import type { CarriedItem, Flag, PerfItem } from "./model";
import { TYPE_RULE, type PerfType } from "./rules";
import { EXECS, M, POOLS, dice, flag, link, make, near } from "./testkit";

type Make = NonNullable<Parameters<typeof make>[0]>;
type Carry = Record<string, CarriedItem>;
const [JAN, FEB] = ["2027-01", "2027-02"];
/** 그 달에 심사한 것으로 옮긴다. since 를 주면 그 달부터 이어 온 성과다 */
const at = (month: string, i: PerfItem, since?: string): PerfItem => ({ ...i, month: since ?? month, months: { ...(since ? { [since]: i.months[M] } : {}), [month]: i.months[M] } });
const month = (m: string, items: PerfItem[], carry: Carry = {}, flags: Flag[] = []) => settle({ month: m, execs: EXECS, items, links: [], carry, doc: { pools: POOLS, flags } });
const sum = (s: ReturnType<typeof settle>) => EXECS.reduce((n, e) => n + s.people[e].points, 0);
const full = (i: PerfItem) => fullOf(Object.values(i.months)[0].verdict);
/** 장부의 계약. done 은 납품과 입금을 마친 정도, prev 는 지난달에 센 것 */
const deal = (id: string, amount: number, done: number, prev?: CarriedItem, p: Make = {}) =>
  make({ id, root: "고객", biz: "studio", type: "sales", money: { amount, projectId: `P-${id}` }, ...p, say: { stage: "won", deliver: done, paid: done, keep: 100, stage0: prev ? "won" : "none", ...p.say }, facts: { amount, signed: true, ...(prev ? { prev: { type: "sales", stage: prev.stage } } : {}) } });
const soft = (id: string, type: PerfType, stage: string, size: number, who = "a", p: Make = {}) => make({ id, root: "고객", biz: "studio", type, who: { [who]: 100 }, ...p, say: { stage, size, ...p.say } });

test("계약한 달과 납품한 달이 달라도, 한 달에 다 끝낸 것과 합계가 같다 — 관계와 제작이 같은 이름으로 함께 있을 때", () => {
  for (const [amount, made, helped] of [[3e6, 5, 4], [3e6, 6, 5], [5e6, 5, 5], [1e7, 6, 5]]) {
    const rest = [soft("film", "asset", "used", made, "c"), soft("help", "trust", "worked", helped, "a")];
    const whole = sum(month(M, [...rest, deal("k", amount, 100)]));
    const dec = month(M, [...rest, deal("k", amount, 0)]);
    const jan = month(JAN, [at(JAN, deal("k", amount, 100, dec.carry.k), M)], dec.carry);
    near(sum(dec) + sum(jan), whole);
    // 계약이 없었을 때보다 그 계약을 다 끝낸 값 넘게 늘지는 않는다
    assert.ok(whole <= sum(month(M, rest)) + full(deal("k", amount, 100)) + 1e-9);
  }
});
test("같은 고객의 둘째 계약을 지난달에 맺고 이번 달에 만들어 납품하면, 첫 계약이 없었을 때와 똑같이 센다", () => {
  for (const [first, second, size, stage] of [[15e6, 3e6, 4, "live"], [15e6, 5e6, 4, "used"], [30e6, 8e6, 5, "live"]] as const) {
    const play = (dec: PerfItem[]) => {
      const one = month(M, dec);
      const two = month(JAN, [at(JAN, deal("second", second, 0))], one.carry);
      return month(FEB, [at(FEB, deal("second", second, 100, two.carry.second), JAN), at(FEB, soft("film", "asset", stage, size, "b"))], two.carry).people.b.points;
    };
    near(play([deal("first", first, 100)]), play([]));
  }
});
test("천장까지만 센 관계도 계약을 도운 일로 이은 점수를 그대로 받는다 — 묶인 일끼리의 이음이 되살아나지는 않는다", () => {
  const go = (amount: number, to: string) => {
    const l = link("help", to);
    const on = (id: string) => (id === to ? { links: { [l.id]: 3 } } : {});
    const items = [soft("film", "asset", "used", 6, "c", { say: on("film") }), soft("help", "trust", "worked", 5, "a"), deal("k", amount, 100, undefined, { who: { b: 100 }, say: on("k") })];
    return settle({ month: M, execs: EXECS, items, links: [l], doc: { pools: POOLS, flags: [] } });
  };
  const s = go(1e7, "k");
  assert.equal(s.items.help.roofed, true);
  assert.deepEqual(s.items.help.mates, ["film"]);
  near(sum({ ...s, people: s.people }), Object.values(s.items).reduce((n, i) => n + i.points, 0));
  assert.ok(s.flows.length === 1 && s.flows[0].points > 0);
  assert.equal(go(3e5, "film").flows.filter((f) => f.points > 1e-9).length, 0);
});
test("한두 시간짜리 일은 지난달에 계약한 거래처의 이름을 쓰거나 장부의 사업을 붙여도 모아서 잰다", () => {
  const names = Array.from({ length: 10 }, (_, k) => `거래처${k}`);
  const { carry } = month(M, names.map((root, k) => deal(`d${k}`, 3e6, 100, undefined, { root })));
  for (const [type, stage] of [["scout", "sent"], ["trust", "gave"], ["ops", "done"]] as [PerfType, string][]) {
    const jan = (p: (k: number) => Make) => sum(month(JAN, names.map((_, k) => at(JAN, soft(`t${k}`, type, stage, 0, "a", p(k)))), carry));
    const each = jan((k) => ({ root: `일${k}` }));
    near(jan((k) => ({ root: names[k] })), each);
    near(jan((k) => ({ root: `일${k}`, money: { amount: 0, projectId: `N${k}` } })), each);
  }
  // 관계와 운영은 이번 달 계약과도 따로 재므로, 이번 달에 계약한 거래처의 이름이나 그 장부를 붙여도 같다
  const deals = names.map((root, k) => deal(`k${k}`, 3e6, 100, undefined, { root }));
  for (const [type, stage] of [["trust", "gave"], ["ops", "done"]] as [PerfType, string][]) {
    const both = (p: (k: number) => Make) => sum(month(M, [...deals, ...names.map((_, k) => soft(`t${k}`, type, stage, 0, "a", p(k)))]));
    const each = both((k) => ({ root: `일${k}` }));
    near(both((k) => ({ root: names[k] })), each);
    near(both((k) => ({ root: `일${k}`, money: { amount: 0, projectId: `P-k${k}` } })), each);
  }
  // 이번 달 계약의 자잘한 제작은 그 계약에 합친다
  const now = month(M, [deal("k", 3e6, 100), soft("fix", "asset", "used", 0)]);
  assert.deepEqual(now.items.fix.mates, ["k"]);
});
test("큰 제안을 견본만 한 계약에 붙여 두어도, 뒤에 온 본 계약에서 마저 뺀다", () => {
  const ask = soft("ask", "scout", "won", 5);
  const play = (dec: PerfItem[]) => {
    const one = month(M, dec);
    const jan = month(JAN, [at(JAN, deal("real", 3e7, 100))], one.carry);
    return { one: sum(one), jan: sum(jan), next: jan.carry };
  };
  const [honest, decoy] = [play([ask]), play([ask, deal("tiny", 1e5, 100)])];
  assert.ok(decoy.one + decoy.jan <= honest.one + honest.jan + full(deal("tiny", 1e5, 100)) + 1e-9, `${decoy.one + decoy.jan} / ${honest.one + honest.jan}`);
  // 한 번 뺀 몫은 그다음 계약에서 또 빼지 않는다
  near(sum(month(FEB, [at(FEB, deal("third", 2e7, 100))], decoy.next)), full(deal("third", 2e7, 100)));
});
test("감사가 끝난 계약과 한 일이라고 묶어도, 묶기 전보다 커지지 않는다", () => {
  const { carry } = month(M, [deal("old", 5e5, 100, undefined, { root: "지난 고객" })]);
  for (const size of [3, 4, 5]) {
    const items = [at(JAN, soft("film", "asset", "used", size)), at(JAN, soft("help", "trust", "worked", size))];
    assert.ok(sum(month(JAN, items, carry, [flag("split", ["old", "film"])])) <= sum(month(JAN, items, carry)) + 1e-9, `${size}`);
  }
});
test("감사가 짚은 자잘한 일은 제 이름의 지난 계약과 처음부터 이어져 있다 — 같은 이름을 하나 더 올렸다고 그제야 이어지지 않는다", () => {
  const { carry } = month(M, [deal("old", 26e6, 40, undefined, { who: { b: 100 } })]);
  const items = [at(JAN, soft("bit", "trust", "gave", 0)), at(JAN, deal("k", 21e6, 0, undefined, { root: "다른 고객" }))];
  const flags = [flag("split", ["bit", "k"])];
  const was = month(JAN, items, carry, flags);
  const is = month(JAN, [...items, at(JAN, soft("more", "trust", "worked", 3, "c"))], carry, flags);
  EXECS.forEach((e) => assert.ok(is.people[e].points >= was.people[e].points - 1e-6, `${e} ${was.people[e].points} → ${is.people[e].points}`));
});
test("나아가고 있는 계약 옆에 같은 이름의 일이나 새 계약을 하나 더 올려도, 올린 사람도 모두의 합계도 줄지 않는다 — 무작위 1,500판", () => {
  const roll = dice(5);
  const n = (k: number) => Math.floor(roll() * k);
  const pick = <T,>(a: readonly T[]) => a[n(a.length)];
  const any = (id: string) => { const type = pick(["asset", "scout", "trust"] as const); return soft(id, type, pick(TYPE_RULE[type].stages).key, 1 + n(6), pick(["a", "b", "c"])); };
  for (let t = 0; t < 1500; t++) {
    const amount = 1e5 * (10 + n(300));
    const by = { who: { b: 100 } };
    const dec = month(M, [...Array.from({ length: 2 + n(2) }, (_, k) => any(`s${k}`)), deal("k", amount, 0, undefined, by)]);
    const now = [at(JAN, deal("k", amount, n(101), dec.carry.k, by), M), ...Array.from({ length: n(3) }, (_, k) => at(JAN, any(`j${k}`)))];
    const extra = at(JAN, roll() < 0.3 ? deal("x", 1e5 * (1 + n(300)), n(101), undefined, { who: { [pick(["a", "b"])]: 100 } }) : any("x"));
    const [was, is] = [month(JAN, now, dec.carry), month(JAN, [...now, extra], dec.carry)];
    const who = extra.people[0].id;
    // 새 계약이 제 점수를 이미 다 받았는데도 모자란 드문 판(만 판에 한둘)은 뺀다 — 딸린 제작이 새 계약으로 옮겨 가, 옛 계약에서 받던 몫이 만든 사람에게 간 것이다
    if (is.items.x.points < is.items.x.full - 1e-6) assert.ok(is.people[who].points >= was.people[who].points - 1e-3, `${t}판 ${who}: ${was.people[who].points} → ${is.people[who].points}`);
    assert.ok(sum(is) >= sum(was) - 1e-6, `${t}판: ${sum(was)} → ${sum(is)}`);
  }
});
