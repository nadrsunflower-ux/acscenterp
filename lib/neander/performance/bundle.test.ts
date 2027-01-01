// ============================================================
//  무엇을 한 번에 재나 — 같은 계약 · 같은 산출물 · 지난달까지 만든 것
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf } from "./engine";
import { EXECS, M, POOLS, flag, make, near, pts, rate, run } from "./testkit";

/** 장부에 있는 계약 한 건 */
const deal = (projectId: string, amount: number, p: Parameters<typeof make>[0] = {}) =>
  make({ type: "sales", biz: "studio", money: { amount, projectId }, ...p, say: { stage: "won", deliver: 100, paid: 100, keep: 100, ...p.say }, facts: { amount, signed: true, paidPct: 100, ...p.facts } });
const works = (p: Parameters<typeof make>[0] = {}) => make({ type: "asset", biz: "studio", ...p, say: { size: 4, stage: "live", ...p.say } });

test("같은 고객과 한 계약이라도 장부에 따로 있으면 저마다 온전히 센다", () => {
  const spring = deal("P1", 12_000_000, { root: "고객" });
  const summer = deal("P2", 24_000_000, { root: "고객" });
  near(pts([spring, summer], "a"), pts([spring], "a") + pts([summer], "a"));
});
test("장부의 한 계약을 셋이 저마다 올려도 계약 하나로 센다", () => {
  const three = ["a", "b", "c"].map((who) => deal("P1", 12_000_000, { root: `${who}의 일`, who: { [who]: 100 } }));
  const s = run(three);
  near(EXECS.reduce((n, e) => n + s.people[e].points, 0), pts([deal("P1", 12_000_000)], "a"));
  near(s.people.a.points, s.people.c.points);
  assert.equal(s.items[three[0].id].by, "deal");
});
test("지난달에 센 계약을 새 이름으로 다시 올리면 더 나아간 만큼만 센다", () => {
  const dec = run([deal("P1", 12_000_000, { id: "old", say: { deliver: 0 } })]);
  const again = deal("P1", 12_000_000, { id: "new", root: "전혀 다른 이름" });
  near(run([again], { carry: dec.carry }).people.a.points, fullOf(again.months[M].verdict) - dec.people.a.points);
});
test("지난달에 센 계약을 다른 이름으로 다시 올려도, 더 낮게 올려도 그때 이름의 제작이 풀려나 다시 세어지지 않는다", () => {
  const dec = run([deal("P1", 18_000_000, { id: "old", root: "고객" })]);
  const film = works({ root: "고객", who: { b: 100 }, say: { size: 5 } });
  const total = (items: Parameters<typeof run>[0]) => EXECS.reduce((n, e) => n + run(items, { carry: dec.carry }).people[e].points, 0);
  const alone = total([film]);
  assert.ok(alone < pts([film], "b") * 0.5, `${alone}`);
  near(total([film, deal("P1", 18_000_000, { root: "다른 이름" })]), alone);
  near(total([film, deal("P1", 18_000_000, { root: "다른 이름", say: { deliver: 0, paid: 0, ratings: rate(1), grade: "C" } })]), alone);
  near(total([film, deal("P1", 1_000_000, { root: "고객" })]), alone);
});
test("다 끝난 계약의 제안 · 제작을 따로 올려도 합계는 계약 점수 그대로다 — 이름이 같거나 같은 장부에 묶였을 때", () => {
  const sale = deal("P1", 12_000_000, { root: "겨울 영상", who: { a: 100 } });
  const plan = make({ root: "겨울 영상", biz: "studio", type: "scout", who: { b: 100 }, say: { size: 2, stage: "won" } });
  const film = works({ root: "촬영본", who: { b: 100 }, money: { amount: 0, projectId: "P1" } });
  const apart = pts([sale], "a") + pts([plan], "b") + pts([film], "b");
  const s = run([sale, plan, film]);
  const all = s.people.a.points + s.people.b.points;
  near(all, fullOf(sale.months[M].verdict));
  assert.ok(all < apart * 0.75 && s.people.a.points > s.people.b.points);
  assert.deepEqual([...s.items[sale.id].mates].sort(), [film.id, plan.id].sort());
  // 제안과 제작이 계약보다 큰 일이면, 계약을 함께 올렸다고 그 둘만 올렸을 때보다 줄지 않는다
  const large = make({ root: "겨울 영상", biz: "studio", type: "scout", who: { b: 100 }, say: { size: 4, stage: "won" } });
  const both = run([sale, large, film]);
  near(both.people.a.points + both.people.b.points, pts([large, film], "b"));
});
test("수행이 남은 계약이면 제작은 그 계약을 다 끝냈을 때의 점수까지만 보탠다", () => {
  const sale = deal("P1", 6_000_000, { root: "겨울 영상", say: { deliver: 0, paid: 0 }, facts: { paidPct: 0 } });
  const done = fullOf(deal("P9", 6_000_000).months[M].verdict);
  const total = (...sizes: number[]) => pts([sale, ...sizes.map((size) => works({ root: "겨울 영상", say: { size } }))], "a");
  const one = total(3);
  near(one, Math.hypot(pts([sale], "a"), fullOf(works({ say: { size: 3 } }).months[M].verdict)));
  assert.ok(one < done);
  // 제작을 여럿으로 쪼개 올려도 다 끝냈을 때의 점수를 넘지 못한다
  near(total(3, 3, 3, 3, 3), done);
  // 제작이 계약보다 큰 일이면 제작 점수다. 몇 건으로 나눠도 산출물 하나의 천장까지
  const film = (size: number) => fullOf(works({ say: { size } }).months[M].verdict);
  near(total(4, 4, 4), film(4) * Math.sqrt(3));
  near(total(4, 4, 4, 4, 4, 4), film(7));
});
test("계약보다 훨씬 큰 제작이면 제작 점수로 센다 — 계약 때문에 줄지 않는다", () => {
  const sale = deal("P1", 1_000_000, { root: "작은 계약" });
  const big = works({ root: "작은 계약", say: { size: 6 } });
  near(pts([sale, big], "a"), pts([big], "a"));
});
test("이름이 같은 계약이 여럿이면 제안은 가장 큰 계약에만 합치고 계약끼리는 섞이지 않는다", () => {
  const small = deal("P1", 3_000_000, { root: "고객" });
  const large = deal("P2", 24_000_000, { root: "고객" });
  const plan = make({ root: "고객", biz: "studio", type: "scout", say: { size: 2, stage: "sent" } });
  const s = run([small, large, plan]);
  near(s.items[small.id].points, fullOf(small.months[M].verdict));
  assert.deepEqual(s.items[plan.id].mates, [large.id]);
});
test("오래 만든 자산이 같은 이름의 새 계약을 깎지 않는다", () => {
  const carry = { old: { root: "문제은행", type: "asset" as const, full: 12, stage: 1 } };
  const sale = deal("P1", 5_000_000, { root: "문제은행" });
  near(pts([sale], "a", { carry }), pts([sale], "a"));
  const typed = make({ root: "문제은행", type: "sales", biz: "studio", say: { stage: "won", keep: 100 }, facts: { amount: 5_000_000 } });
  near(pts([typed], "a", { carry }), pts([typed], "a"));
});
test("한 계약을 장부에 둘로 나눠 적었다고 감사가 보면 합쳐 잰다", () => {
  const two = [deal("P1", 5_000_000, { root: "x" }), deal("P2", 5_000_000, { root: "y" })];
  near(pts(two, "a", { doc: { pools: POOLS, flags: [flag("split", two.map((i) => i.id))] } }), pts([deal("P3", 10_000_000)], "a"));
});
test("겹쳐서 뺀 계약은 다음 달에 혼자 남아도 새로 세지 않고, 남의 바닥에도 깔리지 않는다", () => {
  const paid = (p: Parameters<typeof make>[0], amount: number) => make({ type: "sales", biz: "studio", ...p, say: { stage: "won", deliver: 100, paid: 100, keep: 100 }, facts: { amount, signed: true } });
  const x = paid({ id: "x", root: "p" }, 6_000_000);
  const y = paid({ id: "y", root: "q" }, 5_000_000);
  const dec = run([x, y], { doc: { pools: POOLS, flags: [flag("duplicate", ["x", "y"])] } });
  near(dec.items.y.points, 0);
  near(pts([y], "a", { carry: dec.carry }), 0);
  const fresh = paid({ id: "z", root: "q" }, 5_000_000);
  near(pts([fresh], "a", { carry: dec.carry }), pts([fresh], "a"));
});
test("겹쳐서 뺀 것의 이름으로 묶어도 남은 것과 묶은 것과 같다", () => {
  const [a, b, c] = [5, 4, 3].map((size, n) => make({ id: "abc"[n], root: `r${n}`, say: { size } }));
  const told = (pair: string[]) => run([a, b, c], { doc: { pools: POOLS, flags: [flag("duplicate", ["a", "b"]), flag("split", pair)] } });
  const [by, on] = [told(["b", "c"]), told(["a", "c"])];
  assert.equal(by.items.b.droppedFor, "a");
  near(by.people.a.points, on.people.a.points);
  assert.deepEqual(by.items.c.mates, ["a"]);
  // 겹침만 짚은 것보다 더 받지 않는다
  const loose = run([a, b, c], { doc: { pools: POOLS, flags: [flag("duplicate", ["a", "b"])] } });
  assert.ok(by.people.a.points < loose.people.a.points, `${by.people.a.points} / ${loose.people.a.points}`);
});
test("지난달에 센 것과 겹쳐서 뺀 것의 이름으로 묶어도, 지난달 것과 묶은 것과 같다", () => {
  const carry = run([make({ id: "old", root: "r0", say: { size: 5 } })]).carry;
  const [b, c] = [make({ id: "b", root: "r1", say: { size: 4 } }), make({ id: "c", root: "r2", say: { size: 3 } })];
  const told = (pair: string[]) => run([b, c], { carry, doc: { pools: POOLS, flags: [flag("duplicate", ["old", "b"]), flag("split", pair)] } });
  const [by, on] = [told(["b", "c"]), told(["old", "c"])];
  assert.equal(by.items.b.droppedFor, "old");
  near(by.people.a.points, on.people.a.points);
  // 지난달에 이미 센 만큼은 새 몫에서 빠진다
  assert.ok(by.people.a.points < pts([c], "a"), `${by.people.a.points} / ${pts([c], "a")}`);
});
