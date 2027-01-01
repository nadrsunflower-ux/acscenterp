// ============================================================
//  이름이 같은 것이 여럿일 때 — 계약 둘 · 구독 · 감사가 묶은 것 · 함께 맡은 운영을 여러 달에 걸쳐
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { isIdle, settle } from "./engine";
import type { Flag, Opinion, PerfItem } from "./model";
import { TYPE_RULE, type PerfType } from "./rules";
import { EXECS, M, POOLS, dice, flag, make, near, play, pts, rate, run, type Job } from "./testkit";

const won = (deliver: number, paid = deliver): Partial<Opinion> => ({ stage: "won", deliver, paid });
/** 장부의 계약 */
const deal = (id: string, amount: number, on: Job["on"], more: Partial<Job> = {}): Job => ({ id, type: "sales", who: { b: 100 }, book: `P-${id}`, amount, on, ...more });
/** 한 달에 한 일 */
const work = (id: string, type: PerfType, n: number, stage: string, size: number, more: Partial<Job> = {}): Job => ({ id, type, on: { [n]: { stage, size } }, ...more });
const sum = (s: ReturnType<typeof settle>) => EXECS.reduce((n, e) => n + s.people[e].points, 0);
/** 1월에 감사가 묶기 전과 뒤 */
const tie = (jobs: Job[], ids: string[]) => [play(jobs), play(jobs, { 1: [flag("split", ids)] })];

test("제안하고 계약한 다음 달에 만들어 납품해도, 한 달에 다 한 것과 합계가 같다", () => {
  for (const [ask, amount, made] of [[4, 3e6, 4], [3, 3e6, 4], [4, 5e6, 4], [3, 3e6, 3], [2, 3e6, 3], [3, 5e6, 3], [4, 1e7, 4]]) {
    const pitch = work("ask", "scout", 0, "sent", ask);
    const two = play([pitch, deal("k", amount, { 0: won(0), 1: won(100) }), work("film", "asset", 1, "used", made, { who: { c: 100 } })]);
    near(two.sum, play([pitch, deal("k", amount, { 0: won(100) }), work("film", "asset", 0, "used", made, { who: { c: 100 } })]).sum);
  }
});
test("같은 고객의 앞 계약이 다 끝났으면, 새로 만든 것은 해낼 것이 남은 계약에 붙는다", () => {
  for (const [first, second, size] of [[15e6, 5e6, 4], [8e6, 5e6, 3], [30e6, 8e6, 4], [5e6, 5e6, 3]]) {
    const rest = [deal("second", second, { 0: won(0), 2: won(100) }), work("film", "asset", 1, "used", size, { who: { c: 100 } })];
    const [both, alone] = [play([deal("first", first, { 0: won(100) }), ...rest]), play(rest)];
    near(both.of("film", 1), alone.of("film", 1));
    near(both.sum - both.of("first", 0), alone.sum);
  }
  // 앞 계약의 잔금이 언제 들어오든, 납품이 끝난 작은 계약의 돈이 언제 들어오든 석 달 합계는 같다
  const film = work("film", "asset", 1, "used", 4, { who: { c: 100 } });
  const small = deal("small", 5e6, { 0: won(0), 1: won(30), 2: won(100) }, { who: { a: 100 } });
  near(play([deal("big", 3e7, { 0: won(100, 50), 1: won(100) }), small, film]).sum, play([deal("big", 3e7, { 0: won(100, 50), 2: won(100) }), small, film]).sum);
  const big = deal("big", 3e7, { 0: won(0), 2: won(100) }, { who: { a: 100 } });
  near(play([big, deal("tiny", 5e5, { 0: won(100, 0), 1: won(100) }), film]).sum, play([big, deal("tiny", 5e5, { 0: won(100) }), film]).sum);
});
test("같은 이름의 구독이 있어도, 장부에 잇지 않은 돈에서 지난달까지 센 것을 그대로 뺀다", () => {
  const sub = (root: string, since: number) => deal("sub", 1e5, since ? { 1: won(100) } : { 0: won(100), 1: won(100) }, { root, monthly: true });
  const loose = { book: undefined, who: { c: 100 } };
  const cases: Job[][] = [
    [work("ask", "scout", 0, "sent", 5), { id: "got", type: "fund", who: { c: 100 }, amount: 3e7, on: { 1: { stage: "paid" } } }],
    [work("ask", "scout", 0, "sent", 5), deal("got", 3e7, { 1: won(100) }, loose)],
    [deal("old", 6e6, { 0: won(100) }, loose), deal("again", 6e6, { 1: won(100) }, loose)],
    [deal("one", 1e7, { 0: won(60), 1: won(100) }, loose)],
    [deal("one", 1e7, { 0: won(100), 1: won(100) }, loose)],
  ];
  cases.forEach((jobs) => near(play([...jobs, sub("고객", 1)]).sum, play([...jobs, sub("구독", 1)]).sum));
  cases.slice(2).forEach((jobs) => near(play([...jobs, sub("고객", 0)]).sum, play([...jobs, sub("구독", 0)]).sum));
  // 제안한 달에 맺은 작은 구독은 1년 치 요금만큼만 그 제안을 덮는다 — 나머지는 다음 달의 본 계약에서 뺀다
  cases.slice(0, 2).forEach((jobs) => assert.ok(play([...jobs, sub("고객", 0)]).sum <= play([...jobs, sub("구독", 0)]).sum + 0.5));
  // 구독이 제안보다 한 달 늦게 시작해도 본 계약에서 빼는 몫은 같다
  for (const [size, fee] of [[5, 1e5], [4, 1e5], [5, 3e5]]) {
    const main = (on: Job["on"]) => play([work("ask", "scout", 0, "sent", size), deal("sub", fee, { ...on, 1: won(100), 2: won(100) }, { monthly: true }), deal("big", 3e7, { 2: won(100) })]).of("big", 2);
    near(main({}), main({ 0: won(100) }));
  }
});
test("견본만 했던 계약이 커지면, 다음 계약에서 마저 뺄 몫도 그만큼 줄어든다", () => {
  for (const [size, small, big] of [[4, 5e5, 1e7], [5, 1e6, 2e7], [3, 5e5, 3e6]]) {
    const go = (from: number) => play([work("ask", "scout", 0, "sent", size), deal("k", big, { 0: { ...won(0), amount: from }, 1: won(100) }), deal("next", big, { 2: won(100) })]).sum;
    near(go(small), go(big));
  }
});
test("이미 계약한 거래처에 낸 자잘한 제안도, 그 거래처의 이름으로 적든 다른 이름으로 적든 모아서 잰다", () => {
  const roots = ["가상사", "나상사", "다상사"];
  const deals = roots.map((root, k) => deal(`d${k}`, 3e6, { 0: won(100, 50), 1: won(100) }, { root }));
  const go = (same: boolean) => play([...deals, ...roots.map((root, k) => work(`t${k}`, "scout", 1, "sent", 0, { root: same ? root : `일${k}` }))]).sums[1];
  near(go(true), go(false));
});
test("감사가 고객마다 나눠 올린 견적을 묶어도, 짚지 않은 그 고객들의 계약은 저마다 온전하다", () => {
  const roots = ["가상사", "나상사", "다상사"];
  const deals = roots.map((root, k) => deal(`d${k}`, 1e7, { 0: won(100) }, { root }));
  const asks = roots.map((root, k) => work(`q${k}`, "scout", 0, "sent", 1, { root }));
  const tied = (jobs: Job[]) => play(jobs, { 0: [flag("split", asks.map((a) => a.id))] });
  near(tied([...deals, ...asks]).sum, play([...deals, ...asks]).sum);
  // 저마다 다른 이름이었으면 견적끼리만 한 번에 잰다
  const apart = asks.map((a) => ({ ...a, root: `${a.root} 견적` }));
  near(tied([...deals, ...apart]).sum, play(deals).sum + play(apart).sum / Math.sqrt(3));
});
test("감사가 지난달 일과 이번 달 일을 묶으면 짚은 일만 줄고, 짚지 않은 계약과 남의 일은 그대로다", () => {
  const dev = work("dev", "asset", 0, "used", 4, { root: "앱" });
  const theirs = work("theirs", "asset", 1, "used", 3, { root: "앱", who: { c: 100 } });
  const film = (size: number) => work("film", "asset", 1, "used", size);
  // 계약이 제작보다 크면 제작은 이미 계약 값 안에 있어 줄 것이 없다
  const [was, is] = tie([dev, theirs, deal("k", 1e7, { 1: won(100) }), film(3)], ["dev", "film"]);
  ["k", "film", "theirs"].forEach((id) => near(is.of(id, 1), was.of(id, 1)));
  // 제작이 더 크면 제작에서만 빠지고, 계약은 덜 받지 않는다
  const [before, after] = tie([dev, theirs, deal("k", 3e6, { 1: won(100) }), film(4)], ["dev", "film"]);
  assert.ok(after.of("film", 1) < before.of("film", 1) - 1 && after.of("k", 1) >= before.of("k", 1));
  near(after.of("theirs", 1), before.of("theirs", 1));
  // 도와준 일끼리 짚었으면 도와준 일에서만 뺀다
  const [help, less] = tie([work("t1", "trust", 0, "gave", 3), work("t2", "trust", 1, "gave", 3), deal("k", 1e7, { 1: won(100) })], ["t1", "t2"]);
  near(less.of("k", 1), help.of("k", 1));
  near(less.of("t2", 1), help.of("t2", 1) * (Math.SQRT2 - 1));
  // 지난달에 다른 이름으로 올린 제안을 짚었으면, 처음부터 그 계약의 이름으로 올린 것과 같다
  const pitched = (root: string) => [work("ask", "scout", 0, "sent", 3, { root }), deal("k", 1e7, { 1: won(100) }), film(3)];
  near(tie(pitched("다른 이름"), ["ask", "film"])[1].sum, play(pitched("고객")).sum);
});
test("계약이 하나도 없어도, 감사가 묶은 일만 줄고 이름이 같은 남의 일은 그대로다", () => {
  for (const [type, stage, size] of [["asset", "used", 3], ["asset", "used", 5], ["trust", "gave", 3], ["scout", "sent", 3]] as const) {
    const [was, is] = tie([work("dev", "asset", 0, "used", 4, { root: "앱" }), work("theirs", type, 1, stage, size, { root: "앱", who: { c: 100 } }), work("film", "asset", 1, "used", 4, { root: "홍보" })], ["dev", "film"]);
    near(is.of("theirs", 1), was.of("theirs", 1));
    near(is.of("film", 1), was.of("film", 1) * (Math.SQRT2 - 1));
  }
});
test("감사가 짚은 지난달 제안 한 건만 그 계약의 제안이 된다 — 이름이 같은 남의 제안과 구독은 그대로다", () => {
  for (const size of [3, 4]) {
    const [was, is] = tie([
      work("theirs", "scout", 0, "sent", size, { root: "나상사", who: { c: 100 } }), work("q0", "scout", 0, "sent", 1, { root: "나상사" }),
      work("q1", "scout", 1, "sent", 1, { root: "가상사" }), deal("k", 2e7, { 1: won(100) }, { root: "가상사", who: { c: 100 } }),
    ], ["q0", "q1"]);
    assert.ok(is.of("k", 1) < was.of("k", 1) && was.of("k", 1) - is.of("k", 1) <= was.of("q0", 0) + 1e-6);
    // 제안과 계약을 함께 짚었으면 제안으로 센 만큼은 그 계약에서만 뺀다
    const sub = deal("sub", 1e6, { 0: won(100), 1: won(100) }, { root: "가상사", who: { c: 100 }, monthly: true });
    const [had, now] = tie([work("ask", "scout", 0, "sent", size, { root: "가상사" }), sub, deal("k", 2e7, { 1: won(100) }, { root: "가상사 새단장", who: { a: 100 } })], ["ask", "k"]);
    near(now.of("sub", 1), had.of("sub", 1));
    assert.ok(now.of("k", 1) < had.of("k", 1) - 1);
  }
});
test("이미 맺은 계약 뒤의 새 제안을 다른 이름의 제작과 묶으면, 둘만 함께 재고 그 계약은 그대로다", () => {
  const ons: Job["on"][] = [{ 0: won(100), 1: won(100) }, { 0: won(0), 1: won(100) }, { 0: won(0), 1: won(0), 2: won(100) }];
  for (const on of ons) for (const amount of [3e6, 1e7, 2e7]) for (const type of ["scout", "trust"] as const) {
    const jobs = (root: string) => [deal("k", amount, on), work("ask", type, 1, type === "scout" ? "sent" : "gave", 2, { root }), work("film", "asset", 1, "used", 4, { root: "시안", who: { c: 100 } })];
    const [tied, same] = [tie(jobs("고객"), ["ask", "film"])[1], play(jobs("시안"))];
    ["k", "ask", "film"].forEach((id) => near(tied.of(id, 1), same.of(id, 1)));
    near(tied.sum, same.sum);
  }
});
test("계약에 딸려 지난달에 센 것을 늘려 다시 올리고 감사가 짚으면, 한꺼번에 올린 것과 합계가 같다", () => {
  for (const [amount, size] of [[3e6, 4], [1e7, 3], [1e7, 4], [2e7, 5], [5e7, 5]]) for (const more of [[], ["k"]]) {
    const film = (id: string, n: number) => work(id, "asset", n, "used", size, { who: { c: 100 } });
    const k = deal("k", amount, { 0: won(0), 1: won(0), 2: won(100) });
    near(play([k, film("one", 0), film("two", 1)], { 1: [flag("split", ["one", "two", ...more])] }).sum, play([k, film("one", 0), film("two", 0)]).sum);
  }
  // 제안을 늘려 다시 보내고 그달에 계약했을 때도
  for (const size of [2, 3, 4]) for (const amount of [3e6, 1e7]) {
    const ask = (id: string, n: number) => work(id, "scout", n, "sent", size);
    const k = deal("k", amount, { 1: won(100) });
    near(play([k, ask("one", 0), ask("two", 1)], { 1: [flag("split", ["one", "two"])] }).sum, play([k, ask("one", 0), ask("two", 0)]).sum);
  }
});
test("감사의 묶음은 점수를 줄이기만 하고, 쓰지 않았다고 적은 것은 정말 점수가 그대로다 — 무작위 1,500판", () => {
  const roll = dice(20270104);
  let idle = 0;
  const n = (k: number) => Math.floor(roll() * k);
  const pick = <T,>(a: readonly T[]) => a[n(a.length)];
  const any = (id: string, month: string): PerfItem => {
    const type = pick(["asset", "scout", "trust", "sales", "sales", "fund", "cost", "ops", "ops"] as const);
    const amount = TYPE_RULE[type].money ? 1e5 * (1 + n(300)) : 0;
    const booked = !!amount && roll() < 0.6;
    const i = make({
      id, root: pick(["p", "p", "q", id]), biz: "studio", type, who: roll() < 0.2 ? { a: 60, b: 40 } : { [pick(["a", "b", "c"])]: 100 }, ...(amount ? { money: { amount, ...(booked ? { projectId: `P${id}` } : {}) } } : {}),
      facts: amount ? { amount, ...(booked ? { signed: true } : {}) } : {}, say: { stage: pick(TYPE_RULE[type].stages).key, size: n(7), deliver: n(101), paid: n(101), keep: 100, ratings: rate(1 + n(5)) },
    });
    return { ...i, month, months: { [month]: i.months[M] } };
  };
  for (let t = 0; t < 1500; t++) {
    const dec = Array.from({ length: n(4) }, (_, k) => any(`d${k}`, M));
    const items = [...dec, ...Array.from({ length: 2 + n(4) }, (_, k) => any(`j${k}`, "2027-01"))];
    const { carry } = settle({ month: M, execs: EXECS, items: dec, links: [], doc: { pools: POOLS, flags: [] } });
    const settled = (flags: Flag[]) => settle({ month: "2027-01", execs: EXECS, items, links: [], carry, doc: { pools: POOLS, flags } });
    const go = (flags: Flag[]) => sum(settled(flags));
    const [ids, more] = [items.filter(() => roll() < 0.4), items.filter(() => roll() < 0.3)].map((x) => x.map((i) => i.id));
    const one = go([flag("split", ids)]);
    assert.ok(one <= go([]) + 1e-6, `${t}판 ${ids.join()}: ${go([])} → ${one}`);
    const [is, was] = [settled([flag("split", ids)]).items, settled([]).items];
    if (isIdle(is, flag("split", ids))) Object.keys(is).forEach((id) => near(is[id].points, was[id].points), idle++);
    // 무엇을 먼저 짚었든 같은 값이다
    near(go([flag("split", ids), flag("split", more)]), go([flag("split", [...more].reverse()), flag("split", ids)]));
  }
  assert.ok(idle > 100, `쓰지 않은 묶음 ${idle}`);
});
test("함께 맡은 운영과 혼자 한 운영의 이름이 같으면, 누가 이끌었든 사람마다 제 점수끼리 모은다", () => {
  const ops = (id: string, who: Record<string, number>, size = 3, more: Partial<Opinion> = {}, root = "매장") => make({ id, root, biz: "etc", type: "ops", who, say: { stage: "done", size, ...more } });
  for (const a of [60, 51, 50, 49, 40]) {
    const [pair, solo] = [ops("pair", { a, b: 100 - a }), ops("solo", { b: 100 })];
    near(pts([pair, solo], "b"), Math.hypot(pts([pair], "b"), pts([solo], "b")));
    near(pts([pair, solo], "a"), pts([pair], "a"));
  }
  // 넷을 번갈아 조금 더 했다고 적어도, 한 사람이 늘 조금 더 했다고 적은 것과 같다
  const week = (list: number[]) => sum(run(list.map((b, k) => ops(`w${k}`, { a: 100 - b, b }, 2))));
  near(week([51, 49, 51, 49]), week([50, 50, 50, 50]), 0.002);
  // 한 달 치가 찬 사람이 자잘하고 값진 일을 큰일의 이름으로 붙여도, 다른 이름으로 올린 것보다 더 받지 못한다
  const month = [ops("big", { a: 100 }, 5, { ratings: rate(3) }), ops("next", { a: 100 }, 4, { ratings: rate(3) }, "창고")];
  const bonus = (root: string) => pts([...month, ops("bit", { a: 100 }, 0, { ratings: rate(5) }, root)], "a");
  near(bonus("매장"), bonus("덤"));
});
