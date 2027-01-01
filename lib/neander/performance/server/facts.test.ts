// ============================================================
//  장부 사실 · 심사에 보내는 글 시험 (서버 코드라 react-server 조건으로 돌린다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import type { FinProjectDoc } from "@/lib/neander/finance/project";
import { makeMask } from "../blind";
import { settle, verdictOf } from "../engine";
import type { CarriedItem, PerfItem, PerfLink } from "../model";
import { near, say } from "../testkit";
import { bondsOf, briefOf, changedLines, inputHash } from "./brief";
import { afterCounted, factsOf, monthlyOf, projectFact, seenAfter, standingOf, type AsOf, type Seen } from "./facts";

const M = "2026-12";
const project = (p: Partial<FinProjectDoc> = {}) => ({ id: "p1", code: "PJ-0000-01", name: "가상 구독", client: "가상 고객", status: "ongoing", contractAmount: 3_000_000, vatMode: "excluded", revenues: [], lines: [], ...p }) as unknown as FinProjectDoc;
const fee = (amount: number, paidDate?: string, received?: boolean, dueDate?: string) => ({ id: `${amount}${paidDate}${dueDate}`, kind: "선금", amount, paidDate, received, dueDate }) as unknown as NonNullable<FinProjectDoc["installments"]>[number];
/** 12월 마지막 날에 12월을 본 장부 */
const fact = (p: Partial<FinProjectDoc> = {}, month = M, asOf: AsOf = {}) => projectFact(project(p), 0, month, { today: "2026-12-31", ...asOf });
const item = (p: Partial<PerfItem> = {}): PerfItem => ({
  id: "i1", no: 1, month: M, title: "가상 구독 운영", summary: "영상을 올렸습니다.", biz: "studio", type: "sales", root: "가상", rootLabel: "가상", people: [{ id: "a", did: "기획", claim: 100 }], other: 0,
  qty: [], evidence: [], entries: [], objections: [], confirms: {}, source: "self", months: {}, createdAt: 0, createdBy: "a", updatedAt: 0, money: { amount: 3_000_000, projectId: "p1" }, ...p,
});
const op = say({ biz: "studio", type: "sales", stage: "won", deliver: 40 });

test("정기 계약은 이 달 요금만 뗀다", () => {
  const f = fact({ installments: [fee(1_500_000, "2026-11-10"), fee(1_500_000, "2026-12-15", true)] });
  assert.deepEqual(f.slice, { supply: 1_500_000, paidPct: 100 });
  const facts = factsOf(item(), new Map([["p1", f]]), {}, M);
  assert.equal(facts.amount, 1_500_000);
  assert.equal(facts.monthly, true);
});
test("부가세 포함으로 적은 요금은 공급가로 바꿔 센다", () => {
  const f = fact({ vatMode: "included", contractAmount: 3_300_000, installments: [fee(1_650_000, "2026-11-10"), fee(1_650_000, "2026-12-15", true)] });
  assert.equal(f.slice?.supply, 1_500_000);
});
test("이 달에 받을 날이 아직 적히지 않았으면 한 달 평균으로 보고 받은 돈은 0", () => {
  const f = fact({ installments: [fee(1_500_000, "2026-11-10"), fee(1_500_000)] });
  assert.deepEqual(f.slice, { supply: 1_500_000, paidPct: 0 });
});
test("다음 달에 들어온 돈은 이 달 입금이 아니다", () => {
  const f = fact({ installments: [fee(1_500_000, "2026-12-15", true), fee(1_500_000, "2027-01-15", true)] });
  assert.deepEqual(f.slice, { supply: 1_500_000, paidPct: 100 });
  assert.equal(f.paidPct, 50);
});
test("선금과 잔금으로 나눠 받는 한 번짜리 계약은 구독으로 보지 않는다", () => {
  const f = fact({ status: "active", installments: [fee(1_500_000, "2026-11-10"), fee(1_500_000, "2026-12-15", true)] });
  assert.equal(monthlyOf(item(), f), undefined);
  assert.equal(factsOf(item(), new Map([["p1", f]]), {}, M).amount, 3_000_000);
});
test("구독으로 심사한 성과는 계약이 끝나 상태가 바뀌어도 구독으로 본다", () => {
  const f = fact({ status: "done", installments: [fee(1_500_000, "2026-11-10"), fee(1_500_000, "2026-12-15", true)] });
  const judged = item({ months: { [M]: { verdict: { monthly: true } } } as unknown as PerfItem["months"] });
  assert.equal(factsOf(judged, new Map([["p1", f]]), {}, M).amount, 1_500_000);
});
test("여섯 달 치를 한꺼번에 받으면 여섯 달로 나눠 센다", () => {
  const year = { startDate: "2026-12-01", endDate: "2027-11-30", installments: [fee(6_000_000, "2026-12-05", true), fee(6_000_000, undefined, false, "2027-06-05")] };
  const at = (month: string) => fact(year, month, { today: `${month}-28` }).slice;
  assert.deepEqual(["2026-12", "2027-03", "2027-05"].map(at), Array(3).fill({ supply: 1_000_000, paidPct: 100 }));
  assert.deepEqual(at("2027-06"), { supply: 1_000_000, paidPct: 0 });
});
test("늦게 들어온 요금은 들어온 달의 입금으로 센다 — 그 달 요금의 100%까지", () => {
  const late = (paid: string, own?: string) => fact({ installments: [fee(1_500_000, paid, true, "2026-11-10"), fee(1_500_000, own, !!own, "2026-12-10")] }).slice;
  assert.deepEqual(late("2026-12-20"), { supply: 1_500_000, paidPct: 100 });
  // 그 달 요금까지 함께 들어왔으면 넘친 만큼이 밀린 요금이다
  assert.deepEqual(late("2026-12-20", "2026-12-12"), { supply: 1_500_000, paidPct: 100, late: 1 });
  assert.deepEqual(late("2026-11-12"), { supply: 1_500_000, paidPct: 0 });
});
test("밀린 요금이 그달 요금과 함께 들어오면 밀린 만큼의 입금 몫만 더 센다", () => {
  const books = (paidDate?: string) => new Map([["p1", fact({ installments: [fee(1_500_000, paidDate, !!paidDate, "2026-11-10"), fee(1_500_000, "2026-12-12", true, "2026-12-10")] })]]);
  const stage = (paidDate?: string) => verdictOf(item(), [op], factsOf(item(), books(paidDate), {}, M), []).stage;
  near(stage(), 0.5 + 0.3 * 0.4 + 0.2);
  near(stage("2026-11-12"), stage(), 1e-9);
  near(stage("2026-12-20"), stage() + 0.2);
  assert.match(briefOf({ item: item(), month: M, mask, project: books("2026-12-20").get("p1"), helpers: [], serves: [], kin: [] }), /밀린 요금 1,500,000원도 이번 달에 함께 들어옴/);
});
test("구독이 끝난 뒤 늦게 들어온 마지막 요금은 입금 몫으로만 센다", () => {
  const last = (paid: string) => fact({ status: "done", endDate: "2026-11-30", installments: [fee(1_500_000, "2026-10-10", true, "2026-10-10"), fee(1_500_000, paid, true, "2026-11-10")] }).slice;
  assert.deepEqual(last("2026-12-15"), { supply: 1_500_000, paidPct: 100, tail: true });
  assert.deepEqual(last("2026-11-10"), { supply: 0, paidPct: 0 });
});
test("1월에 맺은 계약은 아직 확정하지 않은 12월에는 계약이 아니다 — 돈이나 계약서의 날짜로 가린다", () => {
  const now = { today: "2027-01-10" };
  const p = { status: "active" as const, startDate: "2027-01-05" };
  assert.equal(fact(p, "2027-01", now).signed, true);
  assert.equal(fact(p, M, { ...now, signedDate: "2027-01-03" }).signed, false);
  assert.equal(fact(p, M, { ...now, signedDate: "2026-12-28" }).signed, true);
  assert.equal(fact({ ...p, installments: [fee(3_000_000, "2026-12-30", true)] }, M, now).signed, true);
  // 날짜로 알 수 없으면 비워 두고, 그 달에 심사할 때 본 것을 따른다
  const unsure = fact(p, M, now);
  assert.equal(unsure.signed, undefined);
  const seen = (signed: boolean) => ({ months: { [M]: { signed } } }) as unknown as PerfItem;
  assert.deepEqual([standingOf(seen(true), M, unsure).signed, standingOf(seen(false), M, unsure).signed], [true, false]);
});
test("12월에 심사할 때 계약 전이던 일이 1월에 계약되면, 시작한 날이 12월로 적혀 있어도 12월의 계약으로 보지 않는다", () => {
  const p = { status: "active" as const, startDate: "2026-12-15" };
  const look = (seen: Seen, signedDate?: string) => fact(p, M, { today: "2027-01-05", seen, signedDate });
  const judgedAt = (day: string, signed = false) => ({ months: { [M]: { signed, judgedAt: Date.parse(`${day}T12:00:00+09:00`) } } }) as unknown as PerfItem;
  const jan = look({ live: "2027-01-04" });
  assert.deepEqual([jan.signed, jan.guessed], [true, true]);
  assert.equal(standingOf(judgedAt("2026-12-20"), M, jan).signed, false);
  assert.equal(standingOf(judgedAt("2026-12-20", true), M, jan).signed, true);
  // 시작한 날보다 먼저 심사한 것이거나 심사한 적이 없으면, 시작한 날로 짐작한다
  assert.deepEqual([standingOf(judgedAt("2026-12-10"), M, jan).signed, standingOf(item(), M, jan).signed], [true, true]);
  // 장부에서 처음 본 날이나 계약서의 날이 있으면 짐작할 것이 없다
  assert.equal(standingOf(judgedAt("2026-12-20"), M, look({ live: "2026-12-28" })).signed, true);
  assert.equal(standingOf(judgedAt("2026-12-20"), M, look({ live: "2027-01-04" }, "2026-12-28")).signed, true);
  // 1월에는 계약된 것이다
  assert.equal(standingOf(judgedAt("2026-12-20"), "2027-01", fact(p, "2027-01", { today: "2027-01-05" })).signed, true);
});
test("끝난 날이 이 달 뒤면 이 달에는 아직 끝나지 않은 것이다", () => {
  const now = { today: "2027-02-10" };
  const p = { status: "done" as const, startDate: "2026-12-01", endDate: "2027-01-20" };
  assert.deepEqual([fact(p, M, now).done, fact(p, "2027-01", now).done], [false, true]);
  assert.equal(fact({ ...p, endDate: undefined }, M, now).done, undefined);
  assert.equal(fact({ status: "active" }).done, false);
});

test("끝난 날이 비어 있으면 장부에서 완료로 처음 본 날로 가린다 — 1월이 됐다고 12월에 끝난 일이 12월에서 빠지지 않는다", () => {
  const p = { status: "done" as const };
  const jan = (seen?: Seen) => { const { signed, done } = fact(p, M, { today: "2027-01-01", seen }); return [signed, done]; };
  assert.deepEqual([fact(p).signed, fact(p).done], [true, true]);
  assert.deepEqual(jan({ live: "2026-12-10", done: "2026-12-31" }), [true, true]);
  assert.deepEqual(jan({ live: "2026-12-10", done: "2027-01-01" }), [true, undefined], "1월에 완료로 바꾼 것을 12월에 끝났다고 보지 않는다");
  assert.deepEqual(jan(), [undefined, undefined]);
  // 적힌 날이 있으면 그것이 먼저다
  assert.equal(fact({ ...p, endDate: "2027-01-20" }, M, { today: "2027-01-25", seen: { done: "2026-12-31" } }).done, false);
});
test("장부에서 처음 본 날은 그대로 지키고, 상태를 되돌리면 지운다", () => {
  const first = seenAfter({ status: "active" }, "2026-12-10");
  assert.deepEqual(first, { live: "2026-12-10" });
  assert.equal(seenAfter({ status: "active" }, "2026-12-20", first), undefined);
  assert.deepEqual(seenAfter({ status: "done" }, "2026-12-31", first), { live: "2026-12-10", done: "2026-12-31" });
  assert.deepEqual(seenAfter({ status: "active" }, "2027-01-02", { live: "2026-12-10", done: "2026-12-31" }), { live: "2026-12-10" });
  assert.deepEqual(seenAfter({ status: "cancelled" }, "2027-01-02", first), {});
  assert.equal(seenAfter({ status: "cancelled" }, "2027-01-02"), undefined);
});
test("들어온 날 없이 「받음」 만 누른 돈은 달이 지난 뒤에는 받기로 한 날로 가린다", () => {
  const rows = [fee(1_500_000, undefined, true, "2026-12-10"), fee(1_500_000, undefined, true, "2027-01-10")];
  const at = (month: string, today: string) => fact({ status: "active", installments: rows }, month, { today }).paidPct;
  assert.deepEqual([at(M, "2026-12-31"), at(M, "2027-01-12"), at("2027-01", "2027-01-12")], [100, 50, 100]);
});
test("앞 달을 확정한 뒤에 적은 앞 달 요금도 한 번은 센다 — 어느 날짜로 적든 두 달의 합이 같다", () => {
  type Rows = ReturnType<typeof fee>[];
  const count = (month: string, installments: Rows, carry: Record<string, CarriedItem>, was = item()) => {
    const books = afterCounted(new Map([["p1", fact({ installments }, month, { today: `${month}-31` })]]), [was], carry);
    const verdict = verdictOf(was, [op], factsOf(was, books, carry, month), []);
    const i: PerfItem = { ...was, months: { ...was.months, [month]: { verdict, opinions: [op], judgedAt: 1, judgementId: "", rounds: 1, rule: "v1", judgeCount: 1 } } };
    const s = settle({ month, execs: ["a"], items: [i], links: [], carry });
    return { i, carry: s.carry, points: s.items.i1.points };
  };
  const own = fee(1_500_000, "2027-01-10", true, "2027-01-10");
  const on = (day?: string) => fee(1_500_000, day, true, "2026-12-10");
  const both = (dec: Rows[number], later: Rows[number]) => {
    const first = count(M, [dec, own], {});
    const next = count("2027-01", [later, own], first.carry, first.i);
    // 두 달을 다 받았으면 그다음 달에 더 셀 것이 없다
    near(next.carry.i1.fees!, 3_000_000);
    return first.points + next.points;
  };
  const intime = both(on("2026-12-20"), on("2026-12-20"));
  ["2027-01-02", "2026-12-31", undefined].forEach((day) => near(both(fee(1_500_000, undefined, false, "2026-12-10"), on(day)), intime));
});

const mask = makeMask([{ id: "a", name: "홍길동", aliases: ["gildong"] }], "씨앗", ["성춘향"]);
const bond = (from: string, to: string | undefined, how: string): PerfLink => ({ id: `${from}>${to}`, from, to, toText: to ? undefined : "내년 입찰", how, createdAt: 1, createdBy: "a" });
test("심사에 보내는 글에는 이름이 없고, 이 일이 도운 곳과 그 사업이 적힌다", () => {
  const helped = item({ id: "i2", title: "홍길동 소개로 온 고객", biz: "edu" });
  const me = item({ title: "협력사 자료 조사", summary: "홍길동 님이 gildong 계정으로 성춘향 님과 정리했습니다." });
  const bonds = bondsOf("i1", [me, helped], [bond("i1", "i2", "홍길동 님이 소개를 부탁했습니다."), bond("i1", undefined, "넣을 예정입니다."), bond("i2", "i1", "바탕이 됐습니다.")]);
  assert.equal(bonds.helpers.length, 1);
  assert.equal(bonds.serves.length, 2);
  const text = briefOf({ item: me, month: M, mask, ...bonds, kin: [] });
  assert.ok(!/홍길동|gildong|성춘향/.test(text), text);
  assert.match(text, /도운 일[^]*AI 교육/);
  assert.match(text, /내년 입찰/);
});
test("심사마다 사람을 늘어놓는 순서가 섞인다 — 늘 같은 사람이 맨 앞에 서지 않는다", () => {
  const people = ["홍길동", "성춘향", "이몽룡", "심청이"].map((name, i) => ({ id: `e${i}`, name }));
  const team = item({ people: people.map((p) => ({ id: p.id, did: `한 일 ${p.id}`, claim: 25 })) });
  const first = Array.from({ length: 40 }, (_, k) => {
    const text = briefOf({ item: team, month: M, mask: makeMask(people, `${k}`), helpers: [], serves: [], kin: [] });
    const rows = [...text.matchAll(/^- (P\d): 한 일 (e\d)/gm)];
    assert.deepEqual(rows.map((m) => m[1]), ["P1", "P2", "P3", "P4"]);
    return rows[0][2];
  });
  assert.equal(new Set(first).size, 4);
});
test("이어진 일이 바뀌면 다시 심사할 수 있고, 그대로면 지문도 그대로다", () => {
  const me = item();
  const none = bondsOf("i1", [me], []);
  assert.equal(inputHash(me, M, none), inputHash({ ...me, updatedAt: 99 }, M, none));
  assert.notEqual(inputHash(me, M, none), inputHash(me, M, bondsOf("i1", [me], [bond("i1", undefined, "넣을 예정입니다.")])));
});
test("다시 심사할 때는 달라진 줄만 뽑는다", () => {
  const before = briefOf({ item: item(), month: M, mask, helpers: [], serves: [], kin: [] });
  const now = briefOf({ item: item({ entries: [{ id: "e", at: 0, by: "a", month: M, text: "고객 회신을 받았습니다." }] as unknown as PerfItem["entries"] }), month: M, mask, helpers: [], serves: [], kin: [] });
  const d = changedLines(before, now);
  assert.equal(d.added.length, 1);
  assert.match(d.added[0], /고객 회신/);
  assert.deepEqual(d.gone, []);
});
