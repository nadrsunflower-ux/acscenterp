// ============================================================
//  성과 관리 계산 시험 — 부풀리기 · 쪼개기 · 끼워 넣기가 통하는지 직접 시도해 본다
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf, middle, settle, shareOut, sizeOfMoney, stageRatio, verdictOf } from "./engine";
import { rootKey, type Facts, type Opinion } from "./model";
import { sanitizeItem } from "./tidy";
import { AUDIT_MAX_CUT, BIZ, CRITERIA, FULL_POINTS, LINK_CAP, NO_AMOUNT_CAP, OPS_MONTH, PAY_UNIT, POOL_WON, TYPES, TYPE_RULE, type Biz } from "./rules";
import { EXECS, M, POOLS, dice, flag, link, make, near, pts, rate, run, say } from "./testkit";

// ---- 규칙표 ------------------------------------------------------
test("유형마다 관점의 무게는 합이 100이고 마지막 단계는 커질수록 크다", () => {
  for (const t of TYPES) {
    assert.equal(CRITERIA.reduce((n, c) => n + TYPE_RULE[t].weights[c], 0), 100, t);
    const pct = TYPE_RULE[t].stages.map((s) => s.pct);
    assert.deepEqual(pct, [...pct].sort((a, b) => a - b), t);
  }
});
test("가운데 값 — 둘뿐이면 낮은 쪽", () => {
  assert.equal(middle([5, 1, 3]), 3);
  assert.equal(middle([5, 1]), 1);
  assert.equal(middle([4]), 4);
});

// ---- 사용자가 직접 든 예 --------------------------------------------
test("16만 개 문제은행에 1,000개를 더해도 점수는 1%도 늘지 않는다", () => {
  const whole = make({ say: { size: 6 }, facts: { qty: [{ label: "문항", before: 0, after: 160_000, unit: "개" }] } });
  const more = make({ say: { size: 6 }, facts: { qty: [{ label: "문항", before: 160_000, after: 161_000, unit: "개" }] } });
  const ratio = pts([more], "a") / pts([whole], "a");
  near(ratio, 1 / 161);
});
const bank = (before: number, after: number, more: Parameters<typeof make>[0] = {}) => {
  const qty = [{ label: "문항", before, after, unit: "개" }];
  return make({ root: "bank", qty, facts: { qty }, ...more });
};
test("1,000개 더, 1,000개 더 — 이어서 셋으로 올려도 한꺼번에 올린 것과 똑같다", () => {
  near(pts([bank(0, 1000), bank(1000, 2000), bank(2000, 3000)], "a"), pts([bank(0, 3000)], "a"));
  near(pts([bank(3000, 3333), bank(3333, 3666), bank(3666, 4000)], "a"), pts([bank(3000, 4000)], "a"));
  // 올릴 때마다 심사가 본 크기가 조금씩 커져도 마지막 크기로 똑같이 잰다
  near(pts([bank(0, 1000, { say: { size: 3 } }), bank(1000, 9000, { say: { size: 5 } })], "a"), pts([bank(0, 9000, { say: { size: 5 } })], "a"));
  // 여럿이 이어 만들어도 합계는 같다. 나누는 것도 양의 제곱근대로라, 세 배를 만들었으면 몫은 √3 배다
  const s = run([bank(0, 1000), bank(1000, 4000, { who: { b: 100 } })]);
  near(s.people.a.points * Math.sqrt(3), s.people.b.points);
  near(s.people.a.points + s.people.b.points, pts([bank(0, 4000)], "a"));
});
test("남이 이어 올린 조각의 품질이 낮으면 그 조각만 낮다", () => {
  const good = bank(0, 1000);
  const poor = bank(1000, 2000, { who: { b: 100 }, say: { ratings: rate(1), grade: "C" } });
  const s = run([good, poor]);
  assert.ok(s.people.b.points < s.people.a.points * 0.2, `${s.people.b.points} / ${s.people.a.points}`);
});
test("맨 위 수량이 일의 양을 나타내지 않으면 심사가 본 몫으로 뺀다", () => {
  const qty = [{ label: "교재", before: 4, after: 5, unit: "종" }];
  const by = (counted: boolean) => make({ say: { stage0: "used", already: 40, counted }, facts: { qty } }).months[M].verdict;
  near(by(true).already, 0.8);
  near(by(false).already, 0.4);
  assert.equal(by(false).alreadyFrom, "judges");
});
test("지난달부터 이어 온 협의는 이번 달에 새로 한 만큼 센다 — 달마다 되풀이해 받지는 못한다", () => {
  const talk = (facts: Facts = {}) => make({ id: "nego", biz: "exp", type: "scout", say: { stage: "sent", stage0: "sent", already: 20, size: 3 }, facts: { signed: false, ...facts } });
  const dec = run([talk()]);
  near(dec.items.nego.points, dec.items.nego.full * 0.8);
  // 다음 달 심사는 지난달까지 한 협의를 이미 있던 몫으로 적는다. 더한 것이 없으면 0점이다
  const next = (already: number) => run([make({ id: "nego", biz: "exp", type: "scout", say: { stage: "sent", stage0: "sent", already, size: 3 }, facts: { signed: false, prev: dec.carry.nego } })], { carry: dec.carry });
  near(next(100).items.nego.points, 0);
  const jan = next(70);
  near(jan.items.nego.points, jan.items.nego.full * 0.3);
  // 그 협의가 계약이 되면 매출로 다시 재고, 그동안 제안으로 센 만큼만 뺀다 — 유형이 다른 단계끼리 견주어 깎지 않는다
  const feb = run([make({ id: "nego", biz: "exp", type: "sales", say: { stage: "won", keep: 100 }, facts: { amount: 12e6, signed: true, prev: dec.carry.nego } })], { carry: jan.carry });
  near(dec.items.nego.points + jan.items.nego.points + feb.items.nego.points, feb.items.nego.full);
  // 지난달에 이미 계약했고 이번 달에 달라진 것이 없으면 새것이 없다
  const won = make({ type: "sales", biz: "exp", say: { stage: "won", stage0: "won", deliver: 50, deliver0: 50, paid: 50, paid0: 50, already: 0 }, facts: { amount: 3e6, signed: true } });
  near(run([won]).items[won.id].points, 0);
});
test("같은 협의는 매출로 적든 기회 발굴로 적든 점수가 같다", () => {
  const as = (type: "sales" | "scout", o: Partial<Opinion>) => verdictOf({ biz: "exp", type, people: [{ id: "a", did: "", claim: 100 }] }, [say({ biz: "exp", type, size: 3, grade: "B", ...o })], { amount: 9e8, signed: false }, []);
  near(fullOf(as("sales", { stage: "won", deliver: 80, paid: 50 })), fullOf(as("scout", { stage: "sent" })));
  // 장부가 계약 전이라 하면 「수주했다」 는 판단도 제안 단계로 되돌린다
  assert.equal(as("scout", { stage: "won" }).stageKey, "sent");
});
test("1,000개씩 열 번 더 적어도 한 번에 10,000개 적은 것과 같다", () => {
  const size = { say: { size: 6 } };
  const ten = Array.from({ length: 10 }, (_, k) => bank(160_000 + k * 1000, 161_000 + k * 1000, size));
  near(pts(ten, "a"), pts([bank(160_000, 170_000, size)], "a"));
  near(pts(ten, "a"), 30 * 0.8 * (10 / 170) * (17 / 30));
});
test("3,000개를 만들고 셋으로 나눠 올려도 한 번에 올린 점수를 넘지 않는다 (같은 묶음 이름)", () => {
  // 크기 눈금은 양의 제곱근에 비례한다: 전체가 3점이면 셋으로 나눈 하나는 1.7점
  const one = make({ root: "set", say: { size: 3 } });
  const three = [1, 2, 3].map(() => make({ root: "set", say: { size: 2 } }));
  assert.ok(pts(three, "a") <= pts([one], "a") * 1.02, `${pts(three, "a")} vs ${pts([one], "a")}`);
});
test("묶음 이름을 다르게 적어 쪼개도 감사가 묶으면 한 번에 잰다", () => {
  const three = [1, 2, 3].map((n) => make({ root: `x${n}`, say: { size: 2 } }));
  const free = pts(three, "a");
  const caught = pts(three, "a", { doc: { pools: POOLS, flags: [flag("split", three.map((i) => i.id))] } });
  near(caught, free / Math.sqrt(3));
});
test("같은 일을 두 번 올리면 하나만 센다", () => {
  const x = make({ say: { size: 5 } });
  const y = make({ say: { size: 4 } });
  const s = run([x, y], { doc: { pools: POOLS, flags: [flag("duplicate", [x.id, y.id])] } });
  near(s.people.a.points, pts([x], "a"));
  assert.equal(s.items[y.id].droppedFor, x.id);
});

// ---- 돈 -----------------------------------------------------------
test("남는 돈이 네 배면 점수는 두 배 — 계약을 넷으로 쪼개도 같다", () => {
  near(sizeOfMoney(12_000_000), 2 * sizeOfMoney(3_000_000));
  const sale = (amount: number, root: string) => make({ root, type: "sales", biz: "studio", say: { stage: "won", deliver: 100, paid: 100, keep: 100 }, facts: { amount, signed: true } });
  near(pts([1, 2, 3, 4].map(() => sale(3_000_000, "c")), "a"), pts([sale(12_000_000, "c")], "a"));
});
test("입금만 되고 일을 안 했으면 다 주지 않는다", () => {
  near(stageRatio("sales", "won", 0, 100), 0.7);
  near(stageRatio("sales", "won", 100, 100), 1);
});
test("장부가 계약 전이면 심사가 계약이라 해도 기회 발굴로 본다", () => {
  const v = verdictOf({ biz: "studio", type: "sales", people: [{ id: "a", did: "", claim: 100 }] }, [say({ type: "sales", stage: "won", deliver: 100, paid: 100 })], { amount: 9e6, signed: false }, []);
  assert.deepEqual([v.type, v.stageKey, v.sizeFrom], ["scout", "sent", "judges"]);
});
test("금액을 적지 않은 매출은 맨 아래 칸, 상대 쪽 문서가 없는 금액은 5.5점까지 — 비워 두는 편이 유리하지 않다", () => {
  const sale = (o: Partial<Opinion>, facts: Facts = {}) => verdictOf({ biz: "studio", type: "sales", people: [{ id: "a", did: "", claim: 100 }] }, [say({ type: "sales", stage: "won", size: 7, keep: 100, ...o })], facts, []);
  assert.deepEqual([sale({}).size, sale({}).capped], [NO_AMOUNT_CAP, true]);
  assert.ok(sale({}).size <= sale({}, { amount: 100_000, signed: true }).size);
  const large = { amount: 100_000_000 };
  assert.deepEqual([sale({ grade: "B" }, large).size, sale({ grade: "B" }, large).capped], [5.5, true]);
  assert.ok(sale({ grade: "A" }, large).size > 15);
  assert.ok(sale({ grade: "B" }, { ...large, signed: true }).size > 15, "장부에 있는 계약은 등급과 상관없이 그 금액");
  near(sale({ grade: "B" }, { amount: 3_000_000 }).size, 3);
});
test("고객이 쓰지 않는 자산은 아무리 커도 큼(10점)까지", () => {
  const v = verdictOf({ biz: "smoat", type: "asset", people: [{ id: "a", did: "", claim: 100 }] }, [say({ size: 7, stage: "live" })], {}, []);
  assert.equal(v.size, 10);
});

// ---- 끼워 넣기 · 남의 점수 깎기 ----------------------------------------
test("같은 묶음에 자잘한 건을 끼워 넣어도 남의 점수가 거의 줄지 않는다", () => {
  const mine = make({ root: "p", who: { a: 100 }, say: { size: 5 } });
  const junk = Array.from({ length: 5 }, () => make({ root: "p", who: { b: 100 }, say: { size: 1, ratings: rate(1), grade: "C" } }));
  assert.ok(pts([mine, ...junk], "a") > pts([mine], "a") * 0.99);
  assert.ok(pts([mine, ...junk], "b") < 0.02);
});
test("내 성과를 하나 더 올렸다고 내 점수가 줄지 않는다", () => {
  const x = make({ root: "p", say: { size: 4 } });
  const y = make({ root: "p", say: { size: 2 } });
  assert.ok(pts([x, y], "a") >= pts([x], "a"));
});
test("반복 업무 — 다른 일이면 더하고, 이름이 같으면 한 묶음이고, 한 사람 것은 다 합쳐도 한 달 치까지다", () => {
  const chore = (p: Parameters<typeof make>[0] = {}) => make({ type: "ops", biz: "etc", ...p, say: { stage: "done", size: 1, ...p.say } });
  const many = (n: number, p: (k: number) => Parameters<typeof make>[0] = () => ({})) => Array.from({ length: n }, (_, k) => chore(p(k)));
  const one = pts([chore()], "a");
  near(pts(many(3), "a"), one * 3);
  near(pts(many(4, () => ({ root: "매장 청소" })), "a"), one * 2);
  // 한 사람의 한 달은 스무 가지로 나눠 적어도 한 달이다
  const full = OPS_MONTH * 0.8;
  near(pts(many(20), "a"), full);
  assert.deepEqual(Object.values(run(many(20)).items)[0].monthFull, ["a"]);
  // 사람을 1% 씩 바꿔 끼워 넣어도 늘지 않고, 사업을 나눠 적어도 마찬가지다
  const mixed = many(20, (k) => ({ who: { a: 99, [["b", "c", "d"][k % 3]]: 1 }, ...(k % 2 ? { biz: "exp" as const } : {}) }));
  assert.ok(pts(mixed, "a") <= full + 1e-9);
  // 남의 한 달과는 상관없다
  near(run([...many(20), chore({ who: { b: 100 } })]).people.b.points, one);
});
test("운영 한 달 천장은 사람에게 있다 — 함께 맡은 운영에서 한 사람의 한 달이 차도 옆 사람의 점수는 그대로다", () => {
  const job = (p: Parameters<typeof make>[0] = {}) => make({ type: "ops", biz: "etc", ...p, say: { stage: "done", size: 5, ...p.say } });
  const shop = job({ id: "shop", who: { a: 60, b: 40 } });
  const alone = run([shop]);
  near(alone.people.b.points, OPS_MONTH * 0.8 * 0.4);
  const both = run([shop, job({ id: "desk" })]);
  near(both.people.b.points, alone.people.b.points);
  near(both.people.a.points, OPS_MONTH * 0.8);
  // 성과의 점수는 넘친 사람의 몫만큼만 낮아지고, 남은 점수를 나눠 갖는 비율의 합은 1이다
  near(both.items.shop.points + both.items.desk.points, both.people.a.points + both.people.b.points);
  near(Object.values(both.items.shop.paid!).reduce((n, x) => n + x, 0), 1);
  assert.deepEqual([both.items.shop.monthFull, both.items.shop.shares], [["a"], { a: 0.6, b: 0.4 }]);
  // 몫이 더 큰 사람이 따로 있는 운영에 제 운영을 더해도 천장을 넘지 못한다
  const half = job({ id: "half", who: { b: 51, a: 49 } });
  near(run([half, job({ id: "desk" })]).people.a.points, OPS_MONTH * 0.8);
  near(run([half, job({ id: "desk" })]).people.b.points, OPS_MONTH * 0.8 * 0.51);
  // 네 사람 밖의 몫은 천장과 상관없이 그대로 빠진다
  const helped = job({ id: "helped", who: { a: 80 }, other: 20, say: { shares: { a: 80 }, other: 20 } });
  near(run([helped]).people.a.points, OPS_MONTH * 0.8 * 0.8);
  near(run([helped, job({ id: "desk" })]).people.a.points, OPS_MONTH * 0.8);
  // 남의 좋은 운영에 1%만 걸쳐 제 천장을 높이지 못한다
  const poor = (k: number) => job({ id: `poor${k}`, say: { ratings: rate(2) } });
  const mine = [poor(1), poor(2), poor(3)];
  const sneak = run([...mine, job({ id: "good", who: { b: 99, a: 1 }, say: { ratings: rate(5) } })]);
  assert.ok(sneak.people.a.points < pts(mine, "a") * 1.02, `${pts(mine, "a")} → ${sneak.people.a.points}`);
});

// ---- 달을 넘기는 수법 -------------------------------------------------
test("제작 완료로 40%를 받은 자산이 다음 달 고객 사용으로 가면 나머지만 받는다", () => {
  const made = make({ root: "p", say: { size: 5, stage: "made" } });
  const dec = run([made]);
  const used = verdictOf(made, [say({ size: 5, stage: "used", stage0: "made" })], {}, []);
  const jan = { ...made, months: { ...made.months, "2027-01": { ...made.months[M], verdict: used } } };
  const next = settle({ month: "2027-01", execs: EXECS, items: [jan], links: [], carry: dec.carry });
  near(next.people.a.points, fullOf(used) - dec.people.a.points);
  near(next.people.a.points + dec.people.a.points, fullOf(used));
});

// ---- 이어진 일 --------------------------------------------------------
test("이어진 일은 점수를 옮길 뿐 새로 만들지 않는다 · 넘기는 몫은 30%까지", () => {
  const help = make({ id: "h1", type: "trust", biz: "etc", who: { b: 100 }, say: { stage: "gave", size: 3 } });
  const more = [2, 3, 4].map((n) => make({ id: `h${n}`, type: "trust", biz: "etc", who: { c: 100 }, say: { stage: "gave", size: 1 } }));
  const links = [help, ...more].map((h, n) => link(h.id, "deal", n));
  const deal = make({ id: "deal", type: "sales", biz: "studio", say: { stage: "won", deliver: 100, paid: 100, links: Object.fromEntries(links.map((l) => [l.id, 3])) }, facts: { amount: 1e7, signed: true } });
  const off = run([deal, help, ...more]);
  const on = run([deal, help, ...more], { links });
  const sum = (s: typeof on) => EXECS.reduce((n, e) => n + s.people[e].points, 0);
  near(sum(on), sum(off));
  near(on.items.deal.given, off.items.deal.points * LINK_CAP);
  assert.ok(on.biz.studio.points.b > 0, "도운 사람이 결과가 난 사업에서 몫을 받는다");
});
test("도움이 도움으로 이어지면 끝까지 거슬러 간다 · 고리는 끊는다", () => {
  const items = [
    make({ id: "x", type: "trust", biz: "etc", who: { b: 100 }, say: { stage: "gave", size: 2 } }),
    make({ id: "y", type: "trust", biz: "etc", who: { c: 100 }, say: { stage: "worked", size: 2, links: { "x>y": 3 } } }),
    make({ id: "z", type: "sales", biz: "studio", who: { a: 100 }, say: { stage: "won", deliver: 100, paid: 100, links: { "y>z": 3 } }, facts: { amount: 1e7, signed: true } }),
  ];
  const s = run(items, { links: [link("x", "y", 1), link("y", "z", 2), link("z", "x", 3)] });
  const z = s.items.z.points;
  near(s.biz.studio.points.c, z * 0.2 * 0.8);
  near(s.biz.studio.points.b, z * 0.2 * 0.2);
  assert.ok(!s.flows.some((f) => f.link === "z>x"));
});
test("지난달에 도운 일도 이번 달 결과에서 몫을 받는다", () => {
  const help = make({ id: "h", type: "trust", biz: "etc", who: { b: 100 }, say: { stage: "gave", size: 3 } });
  const deal = make({ id: "deal", type: "sales", biz: "studio", say: { stage: "won", deliver: 100, paid: 100, links: { "h>deal": 2 } }, facts: { amount: 1e7, signed: true } });
  const jan = { ...deal, month: "2027-01", months: { "2027-01": deal.months[M] } };
  const s = settle({ month: "2027-01", execs: EXECS, items: [help, jan], links: [link("h", "deal")] });
  near(s.biz.studio.share.b, 0.12);
});
test("점수를 옮겨도 근거 없는 연결(세기 0)은 아무것도 받지 못한다", () => {
  const spam = Array.from({ length: 10 }, (_, n) => make({ id: `s${n}`, type: "trust", biz: "etc", who: { b: 100 }, say: { stage: "gave", size: 1 } }));
  const deal = make({ id: "deal", type: "sales", biz: "studio", say: { stage: "won", links: Object.fromEntries(spam.map((s) => [`${s.id}>deal`, 0])) }, facts: { amount: 1e7, signed: true } });
  assert.equal(run([deal, ...spam], { links: spam.map((s, n) => link(s.id, "deal", n)) }).biz.studio.points.b, 0);
});

test("한 덩어리로 함께 잰 것끼리는 이어진 일로 점수를 또 옮기지 않는다", () => {
  const plan = make({ id: "plan", root: "p", type: "scout", biz: "studio", who: { b: 100 }, say: { stage: "sent", size: 3 } });
  const deal = make({ id: "deal", root: "p", type: "sales", biz: "studio", say: { stage: "won", deliver: 100, paid: 100, links: { "plan>deal": 3 } }, facts: { amount: 1e7, signed: true } });
  const links = [link("plan", "deal")];
  assert.deepEqual(run([plan, deal]).items.deal.mates, ["plan"]);
  assert.deepEqual(run([plan, deal], { links }).biz, run([plan, deal]).biz);
  // 이름이 달라 저마다 잰 것이면 옮긴다
  const apart = [{ ...plan, root: "q" }, deal];
  near(run(apart, { links }).items.deal.given, run(apart).items.deal.points * 0.2);
});

// ---- 심사 · 감사 --------------------------------------------------------
test("한 심사가 만점을 줘도 가운데 값이라 움직이지 않는다", () => {
  const item = { biz: "smoat" as Biz, type: "asset" as const, people: [{ id: "a", did: "", claim: 100 }] };
  const fair = verdictOf(item, [say({ judge: "1", size: 3 }), say({ judge: "2", size: 3 }), say({ judge: "3", size: 3 })], {}, []);
  const bent = verdictOf(item, [say({ judge: "1", size: 3 }), say({ judge: "2", size: 3 }), say({ judge: "3", size: 7, ratings: rate(5) })], {}, []);
  near(fullOf(bent), fullOf(fair));
  assert.ok(bent.spread > fair.spread);
});
test("심사 둘만 답하면 점수가 낮은 쪽의 답을 그대로 쓰고, 누구에게 얼마는 둘의 평균으로 한다", () => {
  const item = { biz: "smoat" as Biz, type: "asset" as const, people: ["a", "b"].map((id) => ({ id, did: "", claim: 50 })) };
  const strict = say({ judge: "1", size: 3, stage: "live", shares: { a: 80, b: 20 } });
  const kind = say({ judge: "2", size: 5, stage: "made", ratings: rate(5), shares: { a: 40, b: 60 }, other: 20 });
  const v = verdictOf(item, [strict, kind], {}, []);
  // 칸마다 낮은 쪽을 골라 두 심사 누구보다도 낮은 점수를 만들지 않는다
  near(fullOf(v), Math.min(v.solo["1"], v.solo["2"]));
  assert.deepEqual([v.size, v.stageKey, v.other], [3, "live", 10]);
  near(v.shares.a, 54);
  near(v.shares.b, 36);
});
test("감사는 깎을 수만 있고 절반을 넘기지 못한다", () => {
  const i = make();
  const cut = (n: number) => pts([i], "a", { doc: { pools: POOLS, flags: [flag("exaggerated", [i.id], n), flag("baseline", [i.id], n)] } });
  assert.ok(cut(0.1) < pts([i], "a"));
  near(cut(0.5), pts([i], "a") * (1 - AUDIT_MAX_CUT));
  near(cut(-3), pts([i], "a"));
});
test("사람의 조정은 네 사람이 모두 찬성해야만 먹는다", () => {
  const i = make();
  const ruling = (who: string[]) => ({ rulings: [{ id: "r", month: M, at: 1, by: "a", factor: 1.5, reason: "", approvals: Object.fromEntries(who.map((w) => [w, 1])) }] });
  near(pts([{ ...i, ...ruling(["a", "b", "c"]) }], "a"), pts([i], "a"));
  near(pts([{ ...i, ...ruling(EXECS) }], "a"), pts([i], "a") * 1.5);
});
test("장부에 원가가 있으면 남는 돈은 장부를 따른다 — 끝나지 않은 일은 둘 중 낮은 쪽", () => {
  const v = (facts: Facts) => verdictOf({ biz: "exp", type: "sales", people: [{ id: "a", did: "", claim: 100 }] }, [say({ type: "sales", stage: "won", keep: 60 })], { amount: 1e7, signed: true, ...facts }, []).keepPct;
  assert.equal(v({ keepRate: 0.9 }), 60);
  assert.equal(v({ keepRate: 0.3 }), 30);
  assert.equal(v({ keepRate: 0.9, keepFinal: true }), 90);
});
test("참여자가 모두 확인하면 합의한 몫 그대로, 아니면 심사가 본 몫", () => {
  const i = make({ who: { a: 70, b: 30 } });
  i.months[M].verdict.shares = { a: 50, b: 50 };
  near(run([i]).biz.smoat.share.a, 0.5);
  near(run([{ ...i, confirms: { a: 1 } }]).biz.smoat.share.a, 0.5);
  near(run([{ ...i, confirms: { a: 1, b: 1 } }]).biz.smoat.share.a, 0.7);
});
test("네 사람 밖의 몫 — 심사가 본 만큼은 늘 빠지고, 적어 낸 것이 더 크면 함께 한 사람이 모두 맞다고 해야 빠진다", () => {
  const whole = pts([make()], "a");
  near(pts([make({ say: { other: 40 } })], "a"), whole * 0.6);
  // 혼자 한 성과 — 본인이 맞다고 하면
  near(pts([make({ other: 40 })], "a"), whole);
  near(pts([make({ other: 40, confirms: { a: 1 } })], "a"), whole * 0.6);
  // 둘이 한 일을 한 사람이 「대부분 직원이 했다」 고 적어도 남의 몫은 줄지 않는다
  const two = (confirms: Record<string, number>) => run([make({ who: { a: 50, b: 50 }, other: 40, confirms })]).people.b.points;
  near(two({ a: 1 }), whole / 2);
  near(two({ a: 1, b: 1 }), whole * 0.3);
  // 누가 했는지 확인 중이라고 적은 몫은 밝혀질 때까지 비워 둔다
  near(pts([make({ other: 40, otherWho: "만든 사람 확인 중" })], "a"), whole * 0.6);
  near(pts([make({ other: 40, otherWho: "인쇄 업체" })], "a"), whole);
  // 여럿이 한 일이면 한 사람이 「확인 중」 이라고 적어도 남의 몫이 줄지 않는다 — 모두 맞다고 하거나 심사도 그렇게 보았을 때만
  const pair = (more: Parameters<typeof make>[0]) => run([make({ who: { a: 10, b: 90 }, other: 90, otherWho: "누가 했는지 확인 중", ...more })]).people.b.points;
  near(pair({ confirms: { a: 1 } }), whole * 0.9);
  near(pair({ confirms: { a: 1, b: 1 } }), whole * 0.1 * 0.9);
  near(pair({ confirms: { a: 1 }, say: { other: 90 } }), whole * 0.1 * 0.9);
  // 적어 낸 것보다 심사가 더 크게 보았으면 심사 쪽
  near(pts([make({ other: 10, confirms: { a: 1 }, say: { other: 40 } })], "a"), whole * 0.6);
});
test("지운 성과는 어디에도 남지 않는다", () => {
  const i = make();
  assert.equal(pts([{ ...i, void: { at: 1, by: "", reason: "" } }], "a"), 0);
});

// ---- 확인되지 않은 금액 -----------------------------------------------------
test("「곧 10억」이라고 적기만 한 금액은 크기를 키우지 못한다", () => {
  const said = (amount: number) => make({ type: "sales", say: { stage: "won", deliver: 100, paid: 100, size: 2, grade: "C", ratings: rate(3), keep: 80 }, facts: { amount } });
  const booked = make({ type: "sales", say: { stage: "won", grade: "A", keep: 80 }, facts: { amount: 100_000_000, signed: true, paidPct: 0 } });
  near(pts([said(1_000_000_000)], "a"), pts([said(5_000_000)], "a"));
  assert.ok(pts([said(1_000_000_000)], "a") < 0.5);
  assert.equal(said(1_000_000_000).months[M].verdict.type, "scout");
  assert.ok(booked.months[M].verdict.size > 15);
});

// ---- 돈 나누기 ------------------------------------------------------------
test("항목마다 정확히 50만 원 · 점수가 없으면 0원", () => {
  const thirds = shareOut(["a", "b", "c"].map((who) => ({ who, points: 1 })), EXECS, POOL_WON);
  assert.equal(EXECS.reduce((n, e) => n + thirds.won[e], 0), POOL_WON);
  assert.equal(thirds.won.d, 0);
  assert.equal(EXECS.reduce((n, e) => n + shareOut([], EXECS, POOL_WON).won[e], 0), 0);
});

test("조용한 사업은 모인 점수만큼만 나눈다 — 작은 일 하나가 50만 원을 다 가져가지 못한다", () => {
  const paid = (lines: [string, number][]) => shareOut(lines.map(([who, points]) => ({ who, points })), EXECS, POOL_WON);
  // 16만 문항에 1,000문항을 더한 것 하나뿐인 달
  const tiny = paid([["a", 0.022]]);
  assert.ok(tiny.won.a > 3_000 && tiny.won.a < 4_000, String(tiny.won.a));
  assert.equal(tiny.open, tiny.won.a);
  assert.equal(tiny.share.a, 1);
  // 정해진 점수가 모일 때까지는 남이 더 올려도 내 돈이 줄지 않는다
  const alone = paid([["a", 1]]).won.a;
  near(paid([["a", 1], ["b", 1]]).won.a, alone, PAY_UNIT);
  near(paid([["a", 1], ["b", FULL_POINTS - 1]]).won.a, alone, PAY_UNIT);
  assert.ok(paid([["a", 1], ["b", FULL_POINTS]]).won.a < alone - PAY_UNIT);
  // 다 모이면 50만 원 전부이고, 더 모여도 그대로다
  assert.equal(paid([["a", FULL_POINTS]]).open, POOL_WON);
  assert.equal(paid([["a", 1], ["b", 40]]).open, POOL_WON);
  // 점수가 늘어 나누는 돈이 줄어드는 일은 없다
  let last = 0;
  for (let p = 0; p <= FULL_POINTS * 2; p += 0.01) {
    const { open } = paid([["a", p]]);
    assert.ok(open >= last && open <= POOL_WON);
    last = open;
  }
});

// ---- 아무 자료나 넣어도 지켜지는 것 -------------------------------------------
test("무작위 300 판: 돈 합계 · 점수 합계 · 사람을 바꿔 넣어도 같은 결과", () => {
  const rnd = dice(12345);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(rnd() * 14);
    const ids = Array.from({ length: n }, (_, k) => `r${t}_${k}`);
    const links = ids.flatMap((id) => (rnd() < 0.5 ? [link(pick(ids), id, Math.floor(rnd() * 100))] : [])).filter((l) => l.from !== l.to);
    const items = ids.map((id) => {
      const type = pick(TYPES);
      const p = Math.round(rnd() * 100);
      return make({
        id, root: pick(["p", "q", id]), biz: pick(BIZ), type, who: { [pick(["a", "b"])]: p, [pick(["c", "d"])]: 100 - p }, other: rnd() < 0.2 ? 30 : 0,
        confirms: rnd() < 0.5 ? { a: 1, b: 1, c: 1, d: 1 } : {},
        say: { other: rnd() < 0.2 ? 20 : 0, stage: pick(TYPE_RULE[type].stages).key, stage0: rnd() < 0.5 ? "none" : pick(TYPE_RULE[type].stages).key, already: Math.round(rnd() * 100), size: Math.floor(rnd() * 8), ratings: rate(1 + Math.floor(rnd() * 5)), grade: pick(["A", "B", "C", "D"] as const), deliver: rnd() * 100, paid: rnd() * 100, links: Object.fromEntries(links.filter((l) => l.to === id).map((l) => [l.id, Math.floor(rnd() * 4)])) },
        facts: rnd() < 0.5 ? { amount: Math.round(rnd() * 3e7) } : {},
        ...(rnd() < 0.4 ? { money: { amount: 0, projectId: pick(["P", "Q"]) } } : {}),
      });
    });
    const flags = rnd() < 0.5 ? [flag(pick(["split", "duplicate", "exaggerated"] as const), [pick(ids), pick(ids)], rnd())] : [];
    const s = run(items, { links, doc: { pools: POOLS, flags } });
    for (const b of BIZ) {
      const paid = EXECS.reduce((k, e) => k + s.biz[b].won[e], 0);
      const { open, total: sum } = s.biz[b];
      assert.ok(paid === open && open <= POOL_WON, `${b} ${paid} ${open}`);
      near(open, POOL_WON * Math.min(1, sum / FULL_POINTS), PAY_UNIT);
      EXECS.forEach((e) => assert.ok(s.biz[b].won[e] >= 0 && Number.isFinite(s.biz[b].points[e])));
    }
    // 어떻게 묶여도 저마다 따로 잰 것의 합을 넘지 않고, 0 아래로 내려가지 않는다
    assert.ok(Object.values(s.items).every((i) => i.merged >= 0 && Number.isFinite(i.merged)));
    assert.ok(Object.values(s.items).reduce((k, i) => k + i.merged, 0) <= Object.values(s.items).reduce((k, i) => k + i.full, 0) + 1e-6);
    // 줄을 모두 더하면 성과 점수의 합(외주 몫을 뺀)을 넘지 않는다
    const total = Object.values(s.items).reduce((k, i) => k + i.points, 0);
    assert.ok(s.lines.reduce((k, l) => k + l.points, 0) <= total + 1e-6);
    // 이름이 점수에 영향을 주지 않는다 — a↔b, c↔d 를 맞바꾸면 결과도 그대로 맞바뀐다
    const swap: Record<string, string> = { a: "b", b: "a", c: "d", d: "c" };
    const flip = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [swap[k] ?? k, v]));
    const mirrored = items.map((i) => ({ ...i, people: i.people.map((p) => ({ ...p, id: swap[p.id] })), months: { [M]: { ...i.months[M], verdict: { ...i.months[M].verdict, shares: flip(i.months[M].verdict.shares) } } } }));
    const m = run(mirrored, { links, doc: { pools: POOLS, flags } });
    EXECS.forEach((e) => near(m.people[swap[e]].points, s.people[e].points, 1e-9));
  }
});

// ---- 입력 다듬기 ---------------------------------------------------------
test("몫의 합이 100이 아니거나 임원이 아닌 사람은 받지 않는다 · 주소는 웹 주소만", () => {
  const base = { title: "문제은행 확장", summary: "문항을 새로 만들었습니다.", biz: "smoat", type: "asset", other: 0 };
  assert.equal(sanitizeItem({ ...base, people: [{ id: "a", claim: 60 }] }, EXECS).ok, false);
  assert.equal(sanitizeItem({ ...base, people: [{ id: "zzz", claim: 100 }] }, EXECS).ok, false);
  const at = (url: string) => sanitizeItem({ ...base, people: [{ id: "a", claim: 100 }], evidence: [{ label: "x", url }] }, EXECS);
  // 읽을 수 없는 주소를 말없이 버리면 근거를 낸 줄로 안다 — 고쳐 달라고 돌려보낸다
  const bad = at("javascript:alert(1)");
  assert.ok(!bad.ok && /읽을 수 없습니다/.test(bad.error), JSON.stringify(bad));
  const ok = at("github.com/x/y");
  assert.ok(ok.ok && ok.value.evidence[0].url === "https://github.com/x/y");
});
test("묶음 이름은 띄어쓰기 · 회사 표시가 달라도 같다", () => {
  assert.equal(rootKey("(주)가나 다 라"), rootKey("가나다라"));
});
