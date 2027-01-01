// ============================================================
//  다음 달로 넘어간 일의 계산 시험 — 늘린 만큼은 남고, 센 것은 두 번 세지 않는다
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { fullOf, middlePast, settle, verdictOf } from "./engine";
import type { CarriedItem, Facts, Opinion, PerfItem } from "./model";
import { EXECS, M, POOLS, dice, flag, make, near, pts, run, say } from "./testkit";

const JAN = "2027-01";
type Carry = Record<string, CarriedItem>;
/** 지난달 성과에 이번 달 판단을 얹는다 */
const later = (i: PerfItem, o: Partial<Opinion>, carry: Carry, facts: Facts = {}, over: Partial<PerfItem> = {}): PerfItem => {
  const next = { ...i, ...over };
  const v = verdictOf(next, [say({ biz: i.biz, type: i.type, ...o })], { prev: carry[i.id], ...facts }, []);
  return { ...next, months: { ...i.months, [JAN]: { ...i.months[M], verdict: v } } };
};
/** 그 달에 새로 올린 성과 */
const at = (month: string, i: PerfItem): PerfItem => ({ ...i, month, months: { [month]: i.months[M] } });
const anew = (p: Parameters<typeof make>[0]) => at(JAN, make(p));
const settleJan = (items: PerfItem[], carry: Carry, more: Partial<Parameters<typeof settle>[0]> = {}) => settle({ month: JAN, execs: EXECS, items, links: [], carry, ...more });
const count = (before: number, after: number) => [{ label: "문항", before, after, unit: "개" }];
const deal = (projectId: string | undefined, amount: number, p: Parameters<typeof make>[0] = {}) =>
  make({ type: "sales", biz: "studio", money: { amount, ...(projectId ? { projectId } : {}) }, ...p, say: { stage: "won", deliver: 100, paid: 100, keep: 100, ...p.say }, facts: { amount, signed: true, ...p.facts } });

// ---- 하던 것에 이어서 ------------------------------------------------
test("16만 개에 다음 달 1,000개를 덧붙이면 늘어난 0.6% 만큼 센다 — 0점도, 처음부터 다시도 아니다", () => {
  const bank = make({ id: "bank", say: { size: 7 }, qty: count(0, 160_000), facts: { qty: count(0, 160_000) } });
  const dec = run([bank]);
  const qty = count(160_000, 161_000);
  const jan = settleJan([later(bank, { size: 7, stage0: "used", already: 99, counted: true }, dec.carry, { qty }, { qty })], dec.carry);
  near(jan.items.bank.points, dec.items.bank.full / 161);
  // 덧붙이지 않고 새 성과로 올려도 같다
  const other = anew({ qty, facts: { qty }, root: "bank", say: { size: 7, stage0: "used", already: 99, counted: true } });
  near(settleJan([bank, other], dec.carry).people.a.points, jan.people.a.points);
});
test("전부터 있던 것을 다음 달에 고치면 심사가 본 새 몫만큼 센다", () => {
  const app = make({ id: "app", say: { size: 5, stage: "live" } });
  const dec = run([app]);
  const jan = settleJan([later(app, { size: 5, stage: "live", stage0: "live", already: 80, counted: false }, dec.carry)], dec.carry);
  near(jan.items.app.points, jan.items.app.full * 0.2);
  assert.equal(jan.items.app.mates.length, 0);
});
test("수가 그대로면 수로 재지 않고 심사가 본 몫으로 잰다", () => {
  const app = make({ id: "app", say: { size: 5, stage: "live" }, qty: count(0, 160_000), facts: { qty: count(0, 160_000) } });
  const dec = run([app]);
  const v = later(app, { size: 5, stage: "live", stage0: "live", already: 80, counted: true }, dec.carry, { qty: count(160_000, 160_000) }).months[JAN].verdict;
  assert.equal(v.alreadyFrom, "judges");
  near(v.already, 0.8);
});
test("고쳐만 두고 배포는 다음 달에 하면 이번 달에 절반, 다음 달에 나머지 절반을 센다", () => {
  const redo = (already: number, o: Partial<Opinion> = {}): Partial<Opinion> => ({ size: 5, stage: "live", stage0: "live", already, counted: false, ...o });
  const app = make({ id: "app", say: redo(90) });
  const dec = run([app]);
  const jan = settleJan([later(app, redo(90), dec.carry)], dec.carry);
  near(jan.people.a.points, dec.people.a.points);
  near(jan.people.a.points + dec.people.a.points, dec.items.app.full * 0.2);
});
test("지난달에 더한 것이 없으면 0점이다 — 처음부터 다시 세지 않는다", () => {
  const app = make({ id: "app", say: { size: 5 } });
  const dec = run([app]);
  near(settleJan([later(app, { size: 5, stage0: "used", already: 100 }, dec.carry)], dec.carry).people.a.points, 0);
  // 있던 단계만 적고 몫을 비운 어긋난 답도 모두 있던 것으로 읽는다
  near(settleJan([later(app, { size: 5, stage0: "used", already: 0 }, dec.carry)], dec.carry).people.a.points, 0);
});
test("새 기능만 떼어 재면 그것만큼 센다 — 지난달까지 한 것이 크다고 눌리지 않는다", () => {
  const app = make({ id: "app", say: { size: 6 } });
  const dec = run([app]);
  const item = later(app, { size: 3, stage: "live", stage0: "none", already: 0 }, dec.carry);
  const jan = settleJan([item], dec.carry);
  near(jan.items.app.points, fullOf(item.months[JAN].verdict));
  assert.equal(item.months[JAN].verdict.added, true);
});

// ---- 같은 이름의 다른 성과 옆에서 ----------------------------------------
test("큰 옛것 옆에 있어도 같은 이름의 새 일은 그대로 센다", () => {
  const old = make({ id: "old", root: "문제은행", say: { size: 7 } });
  const dec = run([old]);
  const fresh = anew({ root: "문제은행", who: { b: 100 }, say: { size: 3, stage: "live" } });
  near(settleJan([old, fresh], dec.carry).people.b.points, fullOf(fresh.months[JAN].verdict));
});
test("큰 옛것에 조금 더한 건이 같은 이름의 새 일을 깎지 않는다 — 남이 올려도, 내가 올려도", () => {
  const qty = count(160_000, 161_000);
  const more = (who: string) => make({ root: "문제은행", who: { [who]: 100 }, qty, facts: { qty }, say: { size: 7, stage0: "used", already: 99, counted: true } });
  const feature = make({ root: "문제은행", who: { b: 100 }, say: { size: 3, stage: "live" } });
  const alone = pts([feature], "b");
  assert.ok(pts([feature, more("a")], "b") > alone * 0.99, `${pts([feature, more("a")], "b")} / ${alone}`);
  assert.ok(pts([feature, more("b")], "b") >= alone);
});
test("한 건을 더 올려서 내 합계가 줄어드는 일은 없다 — 무작위 200판", () => {
  const rnd = dice(7);
  for (let t = 0; t < 200; t++) {
    const one = () => make({ root: "p", say: { size: 1 + Math.floor(rnd() * 7), stage0: rnd() < 0.5 ? "none" : "live", already: rnd() < 0.5 ? 0 : Math.round(rnd() * 100), counted: false } });
    const mine = Array.from({ length: 1 + Math.floor(rnd() * 5) }, one);
    assert.ok(pts([...mine, one()], "a") >= pts(mine, "a") - 1e-9);
  }
});
test("감사가 지난달 것을 양만 늘린 것이라고 짚으면, 지난달 것을 바닥에 깔고 넘은 만큼만 센다", () => {
  const old = make({ id: "old", root: "문제은행", say: { size: 6 } });
  const dec = run([old]);
  const ten = Array.from({ length: 10 }, (_, k) => anew({ id: `n${k}`, root: `새 이름 ${k}`, say: { size: 1 } }));
  const free = settleJan([old, ...ten], dec.carry).people.a.points;
  const caught = settleJan([old, ...ten], dec.carry, { doc: { pools: POOLS, flags: [flag("split", ["old", ...ten.map((i) => i.id)])] } });
  assert.ok(free > 7 && caught.people.a.points < 0.25, `${free} → ${caught.people.a.points}`);
  assert.deepEqual(caught.items.n0.over, ["old"]);
});
test("감사가 지난달까지 센 것과 똑같은 일이라고 짚으면 이번 달 것이 빠진다", () => {
  const old = make({ id: "old", say: { size: 3 } });
  const dec = run([old]);
  const again = anew({ id: "again", say: { size: 5 } });
  const s = settleJan([old, again], dec.carry, { doc: { pools: POOLS, flags: [flag("duplicate", ["again", "old"])] } });
  near(s.people.a.points, 0);
  assert.equal(s.items.again.droppedFor, "old");
});

// ---- 제안 → 계약 → 제작 ------------------------------------------------
const pitch = (p: Parameters<typeof make>[0] = {}) => make({ id: "pitch", root: "겨울 영상", biz: "studio", type: "scout", ...p, say: { stage: "sent", size: 4, ...p.say } });
/** 제안은 그 계약의 「계약」 몫(매출이면 절반)과만 겹친다 — 해낸 몫과 받은 돈은 제안과 겹치지 않는다 */
const overlap = (pitched: number, whole: number) => Math.min(pitched, whole / 2);
test("지난달에 제안으로 센 일이 새 이름표의 계약이 되면 그때 센 만큼 뺀다 — 덧붙인 것과 똑같이", () => {
  const dec = run([pitch()]);
  const F = dec.items.pitch.points;
  const won: Partial<Opinion> = { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100 };
  const same = settleJan([later(pitch(), won, dec.carry, { amount: 12e6, signed: true }, { type: "sales", money: { amount: 12e6, projectId: "P1" } })], dec.carry).people.a.points;
  const s = settleJan([pitch(), at(JAN, deal("P1", 12e6, { id: "sale", root: "겨울 영상" }))], dec.carry);
  const full = s.items.sale.full;
  near(same, full - overlap(F, full));
  near(s.items.sale.points, same);
  assert.deepEqual(s.items.sale.over, ["pitch"]);
  // 큰 제안 끝에 작은 계약을 맺어도 해낸 일과 받은 돈은 셈에 남는다
  const small = settleJan([pitch(), at(JAN, deal("P1", 3e6, { id: "sale", root: "겨울 영상" }))], dec.carry).items.sale;
  assert.ok(F > small.full);
  near(small.points, small.full / 2);
});
test("한 번 뺀 제안은 같은 고객의 다음 계약에서 또 빼지 않는다", () => {
  const dec = run([pitch({ root: "고객" })]);
  const one = at(JAN, deal("P1", 12e6, { id: "one", root: "고객" }));
  const jan = settleJan([pitch({ root: "고객" }), one], dec.carry);
  assert.deepEqual(jan.carry.pitch.into, { one: dec.items.pitch.full });
  assert.equal(jan.carry.pitch.open, 0);
  const two = at("2027-02", deal("P2", 9e6, { id: "two", root: "고객" }));
  const feb = settle({ month: "2027-02", execs: EXECS, items: [pitch({ root: "고객" }), one, two], links: [], carry: jan.carry });
  near(feb.items.two.points, feb.items.two.full);
});
test("같은 달에 합쳐 센 제안도 다음 달 다른 계약에서 빼지 않는다", () => {
  const dec = run([pitch({ root: "고객" }), deal("P1", 12e6, { id: "one", root: "고객" })]);
  const s = settleJan([at(JAN, deal("P2", 9e6, { id: "two", root: "고객" }))], dec.carry);
  near(s.items.two.points, s.items.two.full);
});
test("매달 받는 구독에서는 처음 제안한 점수를 달마다 빼지 않는다", () => {
  const dec = run([pitch({ root: "구독 고객" })]);
  const sub = deal("P1", 1_500_000, { id: "sub", root: "구독 고객", facts: { monthly: true } });
  const jan = settleJan([at(JAN, sub)], dec.carry);
  near(jan.items.sub.points, fullOf(sub.months[M].verdict));
  // 구독이 이어지는 동안 같은 고객에게 새로 한 제안은 따로 세고, 구독이 된 제안을 다음 계약에서 빼지 않는다
  const run2 = { ...at("2027-02", sub), months: { [JAN]: sub.months[M], "2027-02": sub.months[M] } };
  const more = at("2027-02", pitch({ id: "more", root: "구독 고객" }));
  const feb = settle({ month: "2027-02", execs: EXECS, items: [run2, more], links: [], carry: jan.carry });
  near(feb.items.sub.points, jan.items.sub.points);
  near(feb.items.more.points, feb.items.more.full);
  const two = at("2027-03", deal("P2", 9e6, { id: "two", root: "구독 고객" }));
  const mar = settle({ month: "2027-03", execs: EXECS, items: [two], links: [], carry: feb.carry });
  near(mar.items.two.points, mar.items.two.full - overlap(feb.items.more.points, mar.items.two.full));
});
const film = (p: Parameters<typeof make>[0] = {}) => anew({ id: "film", root: "겨울 영상", biz: "studio", type: "asset", ...p, say: { size: 4, stage: "live", ...p.say } });
test("지난달에 다 끝낸 계약의 제작을 다음 달에 따로 올려도 더 세지 않는다", () => {
  const sale = deal("P1", 12_000_000, { id: "sale", root: "겨울 영상" });
  const dec = run([sale]);
  for (const p of [{}, { root: "촬영본", money: { amount: 0, projectId: "P1" } }]) {
    const s = settleJan([sale, film(p)], dec.carry);
    near(s.items.film.points, Math.max(0, s.items.film.full - dec.items.sale.full));
    assert.deepEqual(s.items.film.over, ["sale"]);
  }
});
test("지난달 계약을 이번 달에 수행했으면 — 제작으로 올리든 계약에 이어 적든 합계가 계약 점수를 넘지 않는다", () => {
  const signed = deal("P1", 12_000_000, { id: "sale", root: "겨울 영상", say: { deliver: 0, paid: 0 }, facts: { paidPct: 0 } });
  const dec = run([signed]);
  const half = dec.items.sale.full;
  const jan = settleJan([signed, film()], dec.carry);
  near(jan.items.film.points, Math.hypot(half, jan.items.film.full) - half);
  assert.deepEqual(Object.keys(jan.carry.film.into ?? {}), ["sale"]);
  // 2월에 그 계약에 수행 · 입금을 적으면 제작으로 이미 센 만큼은 빠진다
  const won: Partial<Opinion> = { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100, stage0: "won", deliver0: 0, paid0: 0 };
  const paid = later(signed, won, jan.carry, { amount: 12_000_000, signed: true, paidPct: 100 });
  const feb = settle({ month: "2027-02", execs: EXECS, items: [{ ...paid, months: { ...signed.months, "2027-02": paid.months[JAN] } }, film()], links: [], carry: jan.carry });
  near(half + jan.items.film.points + feb.items.sale.points, feb.items.sale.full);
  assert.ok(feb.items.sale.points > 0);
});
test("제안 · 계약 · 제작을 몇 달에 어떻게 나눠 올려도 한 계약에서 나오는 점수는 정해져 있다 — 무작위 2,000판", () => {
  const rnd = dice(11);
  const pick = (n: number) => Math.floor(rnd() * n);
  const months = ["2026-12", "2027-01", "2027-02", "2027-03"];
  for (let t = 0; t < 2000; t++) {
    const signedAt = pick(3);
    const pitches = Array.from({ length: pick(3) }, (_, k) => at(months[pick(signedAt + 1)], pitch({ id: `p${k}`, say: { size: 1 + pick(5) } })));
    const films = Array.from({ length: pick(4) }, (_, k) => at(months[signedAt + pick(4 - signedAt)], make({ id: `f${k}`, root: "겨울 영상", biz: "studio", type: "asset", say: { size: 1 + pick(6), stage: "live" } })));
    let sale = at(months[signedAt], deal("P1", 1e6 * (1 + pick(30)), { id: "sale", root: "겨울 영상", say: { deliver: 0, paid: 0 }, facts: { paidPct: 0 } }));
    const most = fullOf(sale.months[months[signedAt]].verdict) * 2;
    let [carry, sum, deliver] = [{} as Carry, 0, 0];
    months.forEach((month, n) => {
      if (n > signedAt && rnd() < 0.6) {
        const o: Partial<Opinion> = { type: "sales", stage: "won", deliver: Math.min(100, deliver + pick(101)), keep: 100, stage0: "won", deliver0: deliver, paid0: 0 };
        deliver = o.deliver!;
        const next = later(sale, o, carry, { amount: sale.money!.amount, signed: true, paidPct: deliver });
        sale = { ...sale, months: { ...sale.months, [month]: next.months[JAN] } };
      }
      const s = settle({ month, execs: EXECS, items: [sale, ...pitches, ...films].filter((i) => i.months[month]), links: [], carry });
      sum += s.people.a.points;
      carry = s.carry;
    });
    // 같은 달에 한 것끼리는 한 번에 재고, 다른 달에 새로 한 것은 저마다 센다
    const whole = (list: PerfItem[]) => months.reduce((n, m) => n + Math.hypot(...list.flatMap((i) => (i.months[m] ? [fullOf(i.months[m].verdict)] : []))), 0);
    // 계약의 값과 「그 계약 없이 저마다 올린 합」 가운데 큰 쪽을 넘지 않고, 계약 값보다 적지 않다
    const won = most + whole(pitches) - overlap(whole(pitches), most);
    const apart = whole(pitches) + whole(films);
    assert.ok(sum <= Math.max(won, apart) + 1e-6, `${t}판: ${sum} / ${won} / ${apart}`);
    assert.ok(sum >= fullOf(Object.values(sale.months).pop()!.verdict) - 1e-6, `${t}판: 계약 값보다 적게 셌다 ${sum}`);
  }
});
test("장부에 잇지 않은 지난달 매출을 새 이름표로 또 올려도 두 번 세지 않는다", () => {
  const dec = run([deal(undefined, 6e6, { id: "old", root: "강의" })]);
  const s = settleJan([at(JAN, deal(undefined, 6e6, { id: "new", root: "강의" }))], dec.carry);
  near(s.items.new.points, dec.items.old.full * (Math.SQRT2 - 1));
});
test("계약이 깨져 협의로 돌아가도 지난달에 센 점수 위에 또 얹지 않는다", () => {
  const sale = deal("P1", 12_000_000, { id: "sale" });
  const dec = run([sale]);
  const back = later(sale, { type: "scout", stage: "sent", size: 4 }, dec.carry, { signed: false });
  const jan = settleJan([back], dec.carry);
  assert.equal(back.months[JAN].verdict.type, "scout");
  near(jan.people.a.points, 0);
  assert.equal(jan.carry.sale.money, dec.carry.sale.money);
  // 다시 맺어도 앞서 센 것을 넘은 만큼만
  const again = later(back, { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100 }, jan.carry, { amount: 24_000_000, signed: true });
  const feb = settle({ month: "2027-02", execs: EXECS, items: [{ ...again, months: { ...back.months, "2027-02": again.months[JAN] } }], links: [], carry: jan.carry });
  near(feb.people.a.points, feb.items.sale.full - dec.items.sale.full);
});
test("이미 맺은 계약이 있는 고객에게 새로 한 제안은 따로 센다 — 그 계약이 이번 달에 나아가도", () => {
  const half = deal("P1", 3e6, { id: "sale", root: "고객", say: { deliver: 0, paid: 0 }, facts: { paidPct: 0 } });
  const dec = run([half]);
  const won: Partial<Opinion> = { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100, stage0: "won", deliver0: 0, paid0: 0 };
  const paid = later(half, won, dec.carry, { amount: 3e6, signed: true, paidPct: 100 });
  const next = at(JAN, pitch({ root: "고객" }));
  const s = settleJan([paid, next], dec.carry);
  near(s.items.pitch.points, s.items.pitch.full);
  near(s.items.sale.points, s.items.sale.full - dec.items.sale.full);
  // 그 제안이 다음 계약이 되면 그때 뺀다
  const two = at("2027-02", deal("P2", 9e6, { id: "two", root: "고객" }));
  const feb = settle({ month: "2027-02", execs: EXECS, items: [paid, next, two], links: [], carry: s.carry });
  near(feb.items.two.points, feb.items.two.full - overlap(s.items.pitch.points, feb.items.two.full));
});
test("한 성과에 자산과 계약이 이어지면, 자산으로 센 점수를 계약에서 빼지 않는다", () => {
  const app = make({ id: "app", biz: "studio", say: { size: 5 } });
  const dec = run([app]);
  const sold = later(app, { type: "sales", stage: "won", deliver: 100, paid: 100, keep: 100 }, dec.carry, { amount: 3e6, signed: true }, { type: "sales", money: { amount: 3e6, projectId: "P1" } });
  const jan = settleJan([sold], dec.carry);
  near(jan.people.a.points, jan.items.app.full);
  near(jan.carry.app.full, jan.items.app.full);
});

// ---- 심사가 둘뿐일 때 -------------------------------------------------
test("심사가 둘뿐이면 「이번 달 전」은 큰 쪽을 따른다. 한쪽이 처음 생겼다고 하면 크기처럼 작은 쪽", () => {
  assert.equal(middlePast([50, 80]), 80);
  assert.equal(middlePast([0, 80]), 0);
  assert.equal(middlePast([10, 80, 50]), 50);
  const item = { biz: "smoat" as const, type: "asset" as const, people: [{ id: "a", did: "", claim: 100 }] };
  const v = verdictOf(item, [say({ judge: "1", stage0: "made", already: 50 }), say({ judge: "2", stage0: "live", already: 80 })], {}, []);
  near(v.already, 0.8 * 0.6);
});
