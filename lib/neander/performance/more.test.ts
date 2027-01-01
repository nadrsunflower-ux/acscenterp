// ============================================================
//  하나 더 올리면 어떻게 되나 — 나눠 올리기 · 이어 붙이기 · 끼워 넣기로 점수를 늘릴 수도, 남의 것을 줄일 수도 없어야 한다
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf, settle } from "./engine";
import type { CarriedItem, Facts, Flag, Opinion, PerfItem } from "./model";
import { BIZ, OPS_MONTH, SIZE_POINTS, TYPES, TYPE_RULE, type Biz, type PerfType } from "./rules";
import { EXECS, M, POOLS, dice, flag, make, near, pts, rate, run } from "./testkit";

type Make = NonNullable<Parameters<typeof make>[0]>;
const MONTHS = ["2026-12", "2027-01", "2027-02"];
const count = (before: number, after: number) => [{ label: "문항", before, after, unit: "개" }];
const bank = (before: number, after: number, who = "a", more: Partial<Opinion> = {}, id?: string) =>
  make({ ...(id ? { id } : {}), root: "bank", who: { [who]: 100 }, qty: count(before, after), facts: { qty: count(before, after) }, say: { size: 5, ...more } });
const total = (items: PerfItem[]) => EXECS.reduce((n, e) => n + run(items).people[e].points, 0);
const full = (i: PerfItem) => fullOf(Object.values(i.months)[0].verdict);

// ---- 이어 올린 수량 ----------------------------------------------------
test("남의 수량에 이어 크게 늘려도, 따로 올렸을 때보다 더 가져가지 못한다", () => {
  const mine = bank(0, 1000);
  for (const to of [2000, 10_000, 1_000_000]) {
    const theirs = bank(1000, to, "b");
    const s = run([mine, theirs]);
    near(s.people.a.points + s.people.b.points, total([bank(0, to)]));
    assert.ok(s.people.b.points <= pts([theirs], "b") + 1e-9);
    assert.ok(s.people.a.points > 0);
  }
  // 앞의 끝 바로 다음부터 적어도 이어 센 것이다
  near(run([mine, bank(1001, 10_000, "b")]).people.a.points, run([mine, bank(1000, 10_000, "b")]).people.a.points, 0.01);
});
test("둘로 나눠 올린 수량에 남이 조금 더 붙여도, 저마다 제 것만 올렸을 때보다 커지지 않는다", () => {
  const mine = [bank(0, 100, "a", { size: 1 }), bank(100, 100_100, "a", { size: 1 })];
  const s = run([...mine, bank(100_100, 100_200, "b", { size: 6, ratings: rate(1) })]);
  assert.ok(s.people.a.points <= pts(mine, "a") + 1e-9, `${s.people.a.points} ${pts(mine, "a")}`);
  const roll = dice(20270103);
  const pick = <T,>(a: T[]) => a[Math.floor(roll() * a.length)];
  for (let t = 0; t < 1500; t++) {
    let at = pick([0, 0, 500]);
    const items = Array.from({ length: pick([2, 3, 4, 5]) }, () => bank(at, (at += pick([100, 1000, 10_000, 100_000])), pick(["a", "a", "b", "c"]), { size: pick([0, 1, 2, 3, 4, 5, 6]), ratings: rate(pick([1, 2, 3, 4, 5])) }));
    const all = run(items);
    items.forEach((i) => assert.ok(all.items[i.id].points <= full(i) + 1e-9, `${t}판`));
    ["a", "b", "c"].forEach((e) => assert.ok(all.people[e].points <= pts(items.filter((i) => i.people[0].id === e), e) + 1e-9, `${t}판 ${e}`));
    // 하나 더 올렸다고 합계가 줄지도 않는다
    assert.ok(total(items) >= total(items.slice(0, -1)) - 1e-9, `${t}판`);
  }
});
test("이어 올린 것을 제 이름으로 잘게 나눠도 몫이 커지지 않는다", () => {
  const mine = bank(0, 1000);
  const once = run([mine, bank(1000, 10_000, "b")]).people.b.points;
  const thrice = run([mine, bank(1000, 4000, "b"), bank(4000, 7000, "b"), bank(7000, 10_000, "b")]).people.b.points;
  near(thrice, once);
});
test("이어 붙인 것이 형편없거나 크기를 다르게 보았어도, 올리기 전보다 줄지 않고 따로 올린 합을 넘지 않는다", () => {
  const good = bank(0, 1000);
  const poor = bank(1000, 100_000, "a", { ratings: rate(1), grade: "C" });
  assert.ok(pts([good, poor], "a") >= pts([good], "a") - 1e-9);
  // 0.3점짜리에 하나를 더하고 「전체가 아주 크다」 는 판단을 받아도, 앞의 것까지 커지지는 않는다
  const [tiny, one] = [bank(0, 1000, "a", { size: 0 }), bank(1000, 1001, "a", { size: 6 })];
  assert.ok(pts([tiny, one], "a") <= pts([tiny], "a") + pts([one], "a") + 1e-9);
});

// ---- 나눠 올리기 -------------------------------------------------------
test("큰 제품 하나를 같은 이름 여럿으로 나눠 올려도 산출물 하나의 천장까지다", () => {
  const app = (size: number) => make({ root: "앱", say: { size, stage: "live" } });
  const top = pts([app(7)], "a");
  near(pts([app(5), app(5), app(5), app(5)], "a"), top);
  // 이름이 다른 제품은 저마다 센다
  near(pts([make({ root: "가", say: { size: 5, stage: "live" } }), make({ root: "나", say: { size: 5, stage: "live" } })], "a"), top * 2);
});
test("한두 시간짜리 일은 이름을 저마다 다르게 적어도 같은 사람 · 같은 사업이면 모아서 한 번에 잰다", () => {
  const bit = (p: Make = {}) => make({ ...p, say: { size: 0, ...p.say } });
  const one = pts([bit()], "a");
  near(one, SIZE_POINTS[0] * 0.8);
  const many = Array.from({ length: 25 }, () => bit());
  near(pts(many, "a"), one * 5);
  assert.equal(run(many).items[many[0].id].by, "small");
  // 사람이나 사업이 다르면 따로 모은다
  const s = run([...many, bit({ who: { b: 100 } }), bit({ biz: "edu" })]);
  near(s.people.b.points, one);
  near(s.people.a.points, one * 6);
  // 1% 를 끼워 넣어 다른 사람의 일처럼 꾸며도 이끈 사람은 그대로다
  assert.ok(pts(Array.from({ length: 25 }, (_, k) => bit({ who: { a: 99, [["b", "c", "d"][k % 3]]: 1 } })), "a") <= one * 5);
  // 하루가 넘는 일은 모으지 않는다
  near(pts([make({ say: { size: 1 } }), make({ say: { size: 1 } })], "a"), 2 * SIZE_POINTS[1] * 0.8);
  // 자잘한 운영은 여기에 모이고, 큰 운영은 한 달 치까지 따로 센다
  const chores = [bit({ type: "ops", say: { stage: "done" } }), bit({ type: "ops", say: { stage: "done" } }), make({ type: "ops", say: { stage: "done", size: 5 } })];
  assert.ok(pts(chores, "a") <= OPS_MONTH * 0.8 + 1e-9);
});

test("한두 시간짜리 일을 둘씩 같은 이름으로, 또는 지난달과 같은 이름으로 올려도 이름을 저마다 다르게 적은 것과 점수가 같다", () => {
  for (const p of [{}, { type: "scout", say: { stage: "sent" } }, { type: "ops", biz: "etc", say: { stage: "done" } }] as Make[]) {
    const list = (name: (k: number) => string) => Array.from({ length: 20 }, (_, k) => make({ ...p, root: name(k), say: { ...p.say, size: 0 } }));
    const each = pts(list((k) => `일${k}`), "a");
    near(pts(list((k) => `일${k >> 1}`), "a"), each);
    near(pts(list(() => "일"), "a"), each);
    const { carry } = run(list((k) => `일${k}`));
    const next = (name: (k: number) => string) => settle({ month: MONTHS[1], execs: EXECS, items: list(name).map((i) => ({ ...i, month: MONTHS[1], months: { [MONTHS[1]]: i.months[M] } })), links: [], carry }).people.a.points;
    near(next((k) => `일${k}`), next((k) => `새 일${k}`));
  }
  // 지난달에 큰일을 한 이름이라도 이번 달의 자잘한 일은 모은다
  const big = Array.from({ length: 5 }, (_, k) => make({ root: `제품${k}`, say: { size: 5 } }));
  const small = (name: string) => Array.from({ length: 5 }, (_, k) => make({ root: `${name}${k}`, say: { size: 0 } })).map((i) => ({ ...i, month: MONTHS[1], months: { [MONTHS[1]]: i.months[M] } }));
  const jan = (items: PerfItem[]) => settle({ month: MONTHS[1], execs: EXECS, items, links: [], carry: run(big).carry }).people.a.points;
  near(jan(small("제품")), jan(small("다른 일")));
  // 이름이 같은 더 큰 일이 이번 달에 있으면 거기에 합친다
  const [app, fix] = [make({ root: "앱", say: { size: 5 } }), make({ root: "앱", say: { size: 0 } })];
  near(pts([app, fix], "a"), Math.hypot(full(app), full(fix)));
});
test("자잘한 일의 이름이 남과 같아도, 하나를 더 올려 제 점수가 줄지 않는다", () => {
  const bit = (who: string) => make({ root: "제품", who: { [who]: 100 }, say: { size: 0, ratings: rate(4) } });
  const both = [bit("a"), bit("b")];
  for (const say of [{ size: 1, ratings: rate(1), grade: "C", stage: "made" }, { size: 2 }, { size: 0 }] as Partial<Opinion>[]) assert.ok(pts([...both, make({ root: "제품", say })], "a") >= pts(both, "a") - 1e-9);
});

test("운영은 같은 사람의 것끼리만 묶는다 — 한 달을 여러 이름으로 나눠도, 남과 이름이 같아도 점수가 달라지지 않는다", () => {
  const job = (p: Make = {}) => make({ type: "ops", biz: "etc", ...p, say: { stage: "done", ...p.say } });
  const month = pts([job({ say: { size: 5 } })], "a");
  near(month, OPS_MONTH * 0.8);
  near(pts([job({ say: { size: 4 } }), job({ say: { size: 4 } }), job({ say: { size: 4 } })], "a"), month);
  // 같은 매장이라도 저마다 쓴 날은 따로 센다. 천장에 걸린 사람이 하나를 더 올려도 옆 사람 점수는 그대로다
  const [mine, theirs] = [job({ root: "매장", say: { size: 3 } }), job({ root: "매장", who: { b: 100 }, say: { size: 2 } })];
  const s = run([mine, theirs, job({ who: { b: 100 }, say: { size: 5 } })]);
  near(s.people.a.points, SIZE_POINTS[3] * 0.8);
  near(s.people.b.points, month);
  // 감사가 두 사람의 운영을 「쪼개 올림」 으로 짚어도 묶이지 않고, 한 사람 것은 묶인다
  const again = job({ say: { size: 3 } });
  near(run([mine, theirs], { doc: { pools: POOLS, flags: [flag("split", [mine.id, theirs.id])] } }).people.a.points, SIZE_POINTS[3] * 0.8);
  near(run([mine, again], { doc: { pools: POOLS, flags: [flag("split", [mine.id, again.id])] } }).people.a.points, SIZE_POINTS[3] * 0.8 * Math.SQRT2);
});

test("함께 맡은 운영과 같은 이름으로 한 사람이 하나를 더 올려도, 옆 사람의 점수는 그대로고 올린 사람은 제 것만 모아 잰다", () => {
  const job = (who: Record<string, number>, size = 5, root = "매장", p: Make = {}) => make({ type: "ops", biz: "etc", root, who, ...p, say: { stage: "done", size, ...p.say } });
  const both = job({ a: 50, b: 50 });
  const month = OPS_MONTH * 0.8;
  const people = (...items: PerfItem[]) => { const s = run(items); return [s.people.a.points, s.people.b.points]; };
  const same = (got: number[], want: number[]) => got.forEach((x, n) => near(x, want[n]));
  same(people(both), [month / 2, month / 2]);
  same(people(both, job({ a: 100 })), [month, month / 2]);
  same(people(both, job({ b: 100 })), [month / 2, month]);
  // 한 달을 다 채우지 않았으면 제곱해서 더한 뒤 제곱근 — 이름이 다르면 그대로 더한다
  const [pair, solo] = [job({ a: 50, b: 50 }, 3), job({ a: 100 }, 3)];
  const three = SIZE_POINTS[3] * 0.8;
  same(people(pair, solo), [Math.hypot(three / 2, three), three / 2]);
  same(people(pair, job({ a: 100 }, 3, "정산")), [three * 1.5, three / 2]);
  // 네 사람 밖의 몫과 실제로 나눈 비율이 맞는다
  const helped = job({ a: 40, b: 40 }, 3, "매장", { other: 20, say: { stage: "done", size: 3, other: 20 } });
  const s = run([helped, solo]);
  same([s.people.a.points, s.people.b.points], [Math.hypot(three * 0.4, three), three * 0.4]);
  const i = s.items[helped.id];
  near(i.merged * i.paid!.b, three * 0.4);
  assert.ok(i.paid!.a < 0.4 && i.merged < i.full && !i.monthFull);
});

// ---- 겹침 ---------------------------------------------------------------
test("겹침 지적은 이어 붙여 한 무리로 본다 — 지적의 순서와 상관없이 하나만 남는다", () => {
  const [x, y, z] = [make({ say: { size: 5 } }), make({ say: { size: 4 } }), make({ say: { size: 3 } })];
  const flags = [flag("duplicate", [x.id, y.id]), flag("duplicate", [y.id, z.id])];
  for (const list of [flags, [...flags].reverse()]) {
    const s = run([x, y, z], { doc: { pools: POOLS, flags: list } });
    near(s.people.a.points, pts([x], "a"));
    assert.deepEqual([s.items[y.id].droppedFor, s.items[z.id].droppedFor], [x.id, x.id]);
  }
});
test("지난달까지 센 것과 겹친다고 하면 지난달 것이 남는다 — 새로 올린 쪽이 커 보여도", () => {
  const old = make({ id: "old", say: { size: 5 } });
  const dec = run([old]);
  const next = make({ id: "old", say: { size: 5, stage0: "used", already: 95 }, facts: { prev: { type: "asset", stage: 1 } } });
  const again = make({ id: "again", say: { size: 7 } });
  const s = run([next, again], { carry: dec.carry, doc: { pools: POOLS, flags: [flag("duplicate", ["again", "old"])] } });
  near(s.items.again.points, 0);
  near(s.items.old.points, s.items.old.full * 0.05);
});

// ---- 제안과 계약 ---------------------------------------------------------
const sale = (amount: number | undefined, p: Make = {}) =>
  make({ type: "sales", biz: "studio", root: "고객", money: { amount: amount ?? 0, projectId: "P1" }, ...p, say: { stage: "won", deliver: 100, paid: 100, keep: 100, ...p.say }, facts: { ...(amount ? { amount } : {}), signed: true, ...p.facts } });
test("같은 달의 제안은 계약의 「계약」 몫보다 큰 만큼만 얹는다 — 제안을 따로 올려 계약을 부풀리지 못한다", () => {
  const pitch = (size: number) => make({ type: "scout", biz: "studio", root: "고객", say: { stage: "won", size } });
  const won = sale(12_000_000);
  // 계약 4.8점 가운데 「계약」 몫 2.4점보다 작은 제안은 그 안에 든다
  near(pts([won, pitch(2)], "a"), full(won));
  // 그보다 큰 제안은 넘친 만큼만
  near(pts([won, pitch(4)], "a"), full(won) + full(pitch(4)) - full(won) / 2);
});
test("남과 이름을 함께 쓰는 묶음에 내 계약을 올려도, 그 계약을 올리기 전보다 덜 받지 않는다", () => {
  const pitch = make({ type: "scout", biz: "studio", root: "고객", say: { stage: "won", size: 3 } });
  const bond = make({ type: "asset", biz: "studio", root: "고객", who: { b: 100 }, say: { size: 4, stage: "live" } });
  const old = sale(9_000_000, { id: "old", say: { deliver: 0, paid: 0 } });
  const dec = run([old]);
  for (const amount of [1_000_000, 3_000_000, 12_000_000]) {
    const won = sale(amount, { money: { amount, projectId: "P2" }, say: { deliver: 30, paid: 0, ratings: rate(2) } });
    const [was, is] = [run([pitch, bond], { carry: dec.carry }), run([pitch, bond, won], { carry: dec.carry })];
    assert.ok(is.people.a.points >= was.people.a.points - 1e-9, `${amount}: ${was.people.a.points} → ${is.people.a.points}`);
    assert.ok(is.people.a.points + is.people.b.points >= was.people.a.points + was.people.b.points - 1e-9);
  }
});
test("작은 자금이나 계약 하나를 같은 이름으로 끼워도, 묶여 있던 다른 일이 그것을 다 끝낸 값 넘게 늘지 않는다", () => {
  // 다 끝냈을 때의 값 — 계약한 달과 납품한 달이 다르면 이만큼까지 먼저 셀 수 있다
  const done = (i: PerfItem) => full(i) / Object.values(i.months)[0].verdict.stage;
  const soft = (type: PerfType, size: number, stage: string, who = "b") => make({ type, biz: "studio", root: "고객", who: { [who]: 100 }, say: { size, stage } });
  const both = [soft("trust", 5, "gave"), soft("scout", 5, "won")];
  const grant = (amount: number, p: Make = {}) => make({ type: "fund", biz: "studio", root: "고객", money: { amount }, ...p, say: { stage: "won", ...p.say }, facts: { amount } });
  const [before, small] = [total(both), grant(300_000)];
  near(total([...both, small]), before + full(small));
  // 근거가 거의 없는 항목이면 그 항목의 작은 점수만큼만 는다
  const weak = grant(300_000, { say: { grade: "D" } });
  assert.ok(full(weak) < full(small) * 0.5);
  near(total([...both, weak]), before + full(weak));
  // 그래도 같은 고객과 새로 맺은 계약의 큰 제작은 지난달 계약이 있든 없든 똑같이 센다
  const carry = run([sale(18_000_000, { id: "old" })]).carry;
  const second = [sale(5_000_000, { money: { amount: 5_000_000, projectId: "P2" } }), soft("asset", 5, "live")];
  near(EXECS.reduce((n, e) => n + run(second, { carry }).people[e].points, 0), total(second));
  // 무작위 — 하나를 끼웠을 때 느는 것은 0부터 그것을 다 끝낸 값까지
  const roll = dice(20270104);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(roll() * a.length)];
  for (let t = 0; t < 1500; t++) {
    const rest = Array.from({ length: pick([1, 2, 3, 4]) }, () => { const type = pick(["asset", "scout", "trust"] as const); return soft(type, pick([1, 2, 3, 4, 5, 6, 7]), pick(TYPE_RULE[type].stages).key, pick(["a", "b", "c"])); });
    const extra = pick([() => grant(1e5 * (1 + Math.floor(roll() * 300))), () => sale(1e5 * (1 + Math.floor(roll() * 300)))])();
    const more = total([...rest, extra]) - total(rest);
    assert.ok(more >= -1e-6 && more <= done(extra) + 1e-6, `${t}판: ${more} / ${done(extra)}`);
  }
});
test("작은 계약의 금액을 비워 두거나 줄여 적는 편이 유리하지 않다", () => {
  const work = make({ root: "고객", biz: "studio", say: { size: 4, stage: "live" } });
  let last = pts([sale(undefined), work], "a");
  for (const amount of [100_000, 300_000, 1_000_000, 5_000_000, 20_000_000, 80_000_000]) {
    const now = pts([sale(amount), work], "a");
    assert.ok(now >= last - 1e-9, `${amount}: ${now} < ${last}`);
    last = now;
  }
});

// ---- 혼자 한 일을 하나 더 올려도 ---------------------------------------------------
interface Spec {
  id: string;
  month: string;
  type: PerfType;
  root: string;
  biz: Biz;
  who: Record<string, number>;
  facts: Facts;
  projectId?: string;
  say: Partial<Opinion>;
}
type Carry = Record<string, CarriedItem>;
for (const [name, seed, tiny] of [["지난달이 섞인", 20270101, 0], ["한두 시간짜리 일이 많은", 901, 0.6]] as const) test(`혼자 한 일이나 운영을 하나 더 올려도 내 합계도, 모두의 합계도 줄지 않는다 — ${name} 무작위 2,000판`, () => {
  const rnd = dice(seed);
  const n = (k: number) => Math.floor(rnd() * k);
  const pick = <T,>(a: readonly T[]) => a[n(a.length)];
  let seq = 0;
  /** ends — 이름마다 지금까지 센 수. 이어서 올린 것이 자주 나오게 한다 */
  const any = (month: string, ends: Record<string, number>): Spec => {
    const id = `m${++seq}`;
    const type = pick(TYPES);
    const root = pick(["p", "q", id]);
    const projectId = type === "sales" && rnd() < 0.7 ? `P${id}` : undefined;
    const facts: Facts = { ...(TYPE_RULE[type].money && rnd() < 0.9 ? { amount: 1e5 * (1 + n(300)) } : {}), ...(projectId ? { signed: true } : {}), ...(projectId && rnd() < 0.25 ? { monthly: true } : {}) };
    if (type === "asset" && rnd() < 0.5) {
      const from = ends[root] && rnd() < 0.8 ? ends[root] : n(2) * 1000;
      const to = from + pick([1, 10, 100, 1000, 9000, 50_000]);
      ends[root] = Math.max(ends[root] ?? 0, to);
      facts.qty = count(from, to);
    }
    return { id, month, type, root, biz: pick(BIZ.slice(0, 2)), who: type === "ops" && rnd() < 0.5 ? pick([{ a: 50, b: 50 }, { a: 90, b: 10 }, { a: 30, b: 70 }]) : { [pick(["a", "a", "b"])]: 100 }, facts, projectId, say: { stage: pick(TYPE_RULE[type].stages).key, deliver: n(101), paid: n(101), size: tiny && rnd() < tiny ? 0 : n(8), keep: 100, ratings: rate(1 + n(5)), grade: pick(["A", "B", "C"] as const), counted: !!facts.qty } };
  };
  const build = (s: Spec, carry: Carry, month: string): PerfItem => {
    const before = carry[s.id];
    const i = make({ id: s.id, no: 1, root: s.root, biz: s.biz, type: s.type, who: s.who, qty: s.facts.qty ?? [], ...(s.projectId ? { money: { amount: s.facts.amount ?? 0, projectId: s.projectId } } : {}), say: s.say, facts: { ...s.facts, ...(before ? { prev: { type: before.type, stage: before.stage } } : {}) } });
    return { ...i, month: s.month, months: { [month]: i.months[M] } };
  };
  for (let t = 0; t < 2000; t++) {
    const settled = (list: Spec[], month: string, carry: Carry, flags: Flag[] = []) => settle({ month, execs: EXECS, items: list.map((s) => build(s, carry, month)), links: [], carry, doc: { pools: POOLS, flags } });
    const ends: Record<string, number> = {};
    const past: Spec[] = [];
    let carry: Carry = {};
    const h = n(3);
    for (let k = 0; k < h; k++) {
      const list = Array.from({ length: 1 + n(3) }, () => any(MONTHS[k], ends));
      carry = settled(list, MONTHS[k], carry).carry;
      past.push(...list);
    }
    const month = MONTHS[h];
    const now = Array.from({ length: 1 + n(4) }, () => any(month, ends));
    if (past.length && rnd() < 0.4) {
      const o = pick(past);
      now.push(o.facts.monthly ? o : { ...o, say: { ...o.say, stage0: o.say.stage, deliver0: o.say.deliver, paid0: o.say.paid, already: n(101), deliver: Math.min(100, o.say.deliver! + n(50)) } });
    }
    const flags = rnd() < 0.3 && now.length > 1 ? [flag("split", [now[0].id, now[1].id])] : [];
    const was = settled(now, month, carry, flags);
    const extra = any(month, ends);
    const is = settled([...now, extra], month, carry, flags);
    const sum = (s: typeof is) => EXECS.reduce((k, e) => k + s.people[e].points, 0);
    // 운영은 사람마다 따로 재므로 이름이 없는 사람의 것도 줄지 않는다. 여럿의 일이 계약과 한 묶음이면 나누는 비율이 아주 조금 움직일 수 있다
    (extra.type === "ops" ? EXECS : Object.keys(extra.who)).forEach((e) => assert.ok(is.people[e].points >= was.people[e].points - 2e-3, `${t}판: ${extra.type} 하나를 더 올렸더니 ${e} ${was.people[e].points} → ${is.people[e].points}`));
    assert.ok(sum(is) >= sum(was) - 1e-6, `${t}판: 모두의 합이 줄었다`);
    // 함께 쟀다고 따로 쟀을 때보다 커지는 성과도 없고, 올린 순서도 상관없다
    Object.values(is.items).forEach((i) => assert.ok(i.merged >= 0 && i.merged <= i.full + 1e-6, `${t}판: ${i.merged} / ${i.full}`));
    const back = settled([extra, ...[...now].reverse()], month, carry, flags);
    EXECS.forEach((e) => near(back.people[e].points, is.people[e].points));
  }
});
