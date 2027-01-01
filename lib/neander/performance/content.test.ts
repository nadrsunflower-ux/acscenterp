// ============================================================
//  달마다 따로 보관하는 내용의 시험 — 1월에 이어 적어도 12월은 12월 그대로
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { MAY, appendAt, bodyPrint, contentMonth, isLate, itemAt, itemsAt, linksAt, onlyProofs, recounted, seenKey, sinceOf, writeAt, type Written } from "./content";
import type { ItemBody, MonthDoc, PerfItem, PerfLink } from "./model";
import { dice } from "./testkit";

const [NOV, DEC, JAN, FEB] = ["2026-11", "2026-12", "2027-01", "2027-02"];
const ORDER = ["a", "b", "c", "d"];
const bank = (p: Partial<PerfItem> = {}): PerfItem => ({
  id: "i1", no: 1, month: DEC, title: "문제은행", summary: "문제 1,000개를 만들었습니다.", biz: "smoat", type: "asset", root: "문제은행", rootLabel: "문제은행",
  people: [{ id: "a", did: "출제", claim: 70 }, { id: "b", did: "검수", claim: 30 }], other: 0, qty: [{ label: "문항", before: 0, after: 1000, unit: "개" }],
  evidence: [{ id: "e1", label: "문항 표" }], entries: [], objections: [], confirms: { a: 1, b: 2 }, source: "self", months: {}, createdAt: 0, createdBy: "a", updatedAt: 0, ...p,
});
/** 서버가 적는 것과 같은 모양으로 문서에 넣는다 */
const put = (i: PerfItem, w: Written): PerfItem => ({ ...i, ...Object.fromEntries(MAY.map((k) => [k, null])), ...w.body, at: w.at, past: w.past });
const add = (i: PerfItem, month: string, p: { who?: string[]; qtyAfter?: number; text?: string } = {}): PerfItem => {
  const text = p.text ?? "문제를 더 만들었습니다.";
  const who = p.who ?? ["a"];
  const w = appendAt(i, month, { who, text, qtyAfter: p.qtyAfter, by: who[0], now: 9, order: ORDER });
  return { ...put(i, w), entries: [...i.entries, { id: `${month}${i.entries.length}`, month, at: 9, by: who[0], text, who }] };
};
const bodyAt = (i: PerfItem, m: string): Partial<PerfItem> => {
  const { months: _m, entries: _e, objections: _o, ...rest } = itemAt(i, m);
  return JSON.parse(JSON.stringify(rest));
};

test("다음 달에 덧붙여도 앞 달에 본 내용은 한 글자도 바뀌지 않는다", () => {
  const dec = bank();
  const jan = add(dec, JAN, { qtyAfter: 1500, who: ["b"] });
  assert.equal(contentMonth(jan), JAN);
  assert.deepEqual({ ...bodyAt(jan, DEC), at: DEC }, { ...bodyAt(dec, DEC), at: DEC });
  assert.equal(itemAt(jan, DEC).entries.length, 0);
  assert.deepEqual(itemAt(jan, JAN).qty[0], { label: "문항", before: 1000, after: 1500, unit: "개" });
});
test("다음 달에 처음 덧붙이면 몫을 그 달에 한 사람끼리 똑같이 나누고 확인도 다시 받는다", () => {
  const jan = add(bank(), JAN, { who: ["b", "c"] });
  assert.deepEqual(jan.people.map((p) => [p.id, p.claim]), [["a", 0], ["b", 50], ["c", 50]]);
  assert.deepEqual(jan.confirms, { b: 9 });
  assert.deepEqual(add(bank(), JAN, { who: ["a", "b", "c"] }).people.map((p) => p.claim), [34, 33, 33]);
  // 같은 달에 또 덧붙이는 것은 몫을 건드리지 않는다. 내용이 늘었으니 확인은 덧붙인 사람 것만 남는다
  const again = add(jan, JAN, { who: ["b"], qtyAfter: 1200 });
  assert.deepEqual(again.people.map((p) => p.claim), [0, 50, 50]);
  assert.deepEqual(add({ ...jan, confirms: { b: 1, c: 1 } }, JAN, { who: ["c"] }).confirms, { c: 9 });
  assert.deepEqual(again.qty[0], { label: "문항", before: 1000, after: 1200, unit: "개" });
});
test("이름이 없던 사람이 덧붙이면 스스로 들어온 사람이 된다 — 몫을 이미 나눈 달이면 0%이고 확인한 것으로 보지 않는다", () => {
  const jan = add(bank(), JAN, { who: ["c"] });
  const c = jan.people.find((p) => p.id === "c")!;
  assert.deepEqual([c.claim, c.joined, jan.confirms], [100, true, { c: 9 }], "그 달 첫 덧붙임이면 그 달 몫은 본인 것이다");
  const dec = add(bank(), DEC, { who: ["d"] });
  const d = dec.people.find((p) => p.id === "d")!;
  assert.deepEqual([d.claim, d.joined, dec.confirms], [0, true, {}]);
  assert.deepEqual(dec.people.map((p) => p.claim), [70, 30, 0]);
  // 0%로 적힌 사람이 한 번 더 덧붙여도 그 0%를 확인한 것이 되지 않는다 — 그 달에 남이 먼저 덧붙여 0%로 밀린 사람도
  assert.deepEqual(add(dec, DEC, { who: ["d"] }).confirms, {});
  const second = add(add(bank(), JAN, { who: ["a"] }), JAN, { who: ["b"] });
  assert.deepEqual([second.people.map((p) => p.claim), second.confirms], [[100, 0], {}]);
  // 다른 사람이 이름을 적어 넣은 것은 스스로 들어온 것이 아니다
  const named = add(bank(), JAN, { who: ["b", "c"] });
  assert.equal(named.people.find((p) => p.id === "c")!.joined, undefined);
});
test("조사하며 센 수를 사람이 늘려 적으면 어디서 센 수인지도 바뀐다", () => {
  const counted = [{ label: "문항", before: 0, after: 1000, unit: "개", source: "저장소 파일을 셈" }];
  const more = (source: PerfItem["source"], qtyAfter?: number) => add(bank({ source, qty: counted }), DEC, { qtyAfter }).qty[0].source;
  assert.equal(more("survey", 1200), "지금 수는 덧붙인 사람이 적음");
  assert.equal(more("survey"), "저장소 파일을 셈");
  assert.equal(more("self", 1200), "저장소 파일을 셈");
});
test("손대지 않은 다음 달에는 앞 달 내용이 그대로 보이고, 수는 늘지 않은 것으로 센다", () => {
  const i = itemAt(bank(), JAN);
  assert.equal(i.at, DEC);
  assert.deepEqual(i.qty[0], { label: "문항", before: 1000, after: 1000, unit: "개" });
});

test("앞 달을 고치면 뒤 달에서 손대지 않은 칸만 따라온다", () => {
  const jan = add(bank(), JAN, { qtyAfter: 1500, who: ["b"] });
  const renamed = put(jan, writeAt(jan, JAN, { summary: "1월에 새로 적은 내용입니다." }));
  const fixed = put(renamed, writeAt(renamed, DEC, { title: "영어 문제은행", summary: "12월 내용을 고쳤습니다.", qty: [{ label: "문항", before: 0, after: 1200, unit: "개" }], people: [{ id: "a", did: "출제와 검수", claim: 100 }] }));
  const at = (m: string) => itemAt(fixed, m);
  assert.deepEqual([at(DEC).title, at(DEC).summary, at(DEC).qty[0].after, at(DEC).people.length], ["영어 문제은행", "12월 내용을 고쳤습니다.", 1200, 1]);
  assert.deepEqual([at(JAN).title, at(JAN).summary], ["영어 문제은행", "1월에 새로 적은 내용입니다."]);
  assert.deepEqual([at(JAN).qty[0].before, at(JAN).qty[0].after], [1200, 1500]);
  assert.deepEqual(at(JAN).people.map((p) => p.claim), [0, 100], "몫은 달마다 따로라 앞 달을 고쳐도 그대로다");
  assert.equal(fixed.at, JAN);
});
test("앞 달에 근거를 더하거나 빼면 뒤 달에도 같이 되고, 뒤 달에만 낸 근거는 남는다", () => {
  const e = (id: string) => ({ id, label: `근거 ${id}` });
  const jan = add(bank(), JAN);
  const more = put(jan, writeAt(jan, JAN, { evidence: [...jan.evidence, e("e3")] }));
  const next = put(more, writeAt(more, DEC, { evidence: [e("e2")] }));
  assert.deepEqual(itemAt(next, DEC).evidence.map((x) => x.id), ["e2"]);
  assert.deepEqual(itemAt(next, JAN).evidence.map((x) => x.id).sort(), ["e2", "e3"]);
});
test("뒤 달에서 고친 근거는 앞 달을 고치거나 거기서 빼도 그대로 남는다", () => {
  const jan = add(bank(), JAN);
  const noted = put(jan, writeAt(jan, JAN, { evidence: [{ id: "e1", label: "문항 표", note: "1월에 채운 뒤의 표입니다." }] }));
  for (const evidence of [[], [{ id: "e1", label: "12월 문항 표" }]]) {
    const fixed = put(noted, writeAt(noted, DEC, { evidence }));
    assert.deepEqual(itemAt(fixed, DEC).evidence, evidence);
    assert.deepEqual(itemAt(fixed, JAN).evidence, [{ id: "e1", label: "문항 표", note: "1월에 채운 뒤의 표입니다." }]);
  }
});
test("비운 칸은 비운 채로 — 앞 달의 돈이나 날짜가 뒤 달에 비어 보이지도, 되살아나지도 않는다", () => {
  const dec = bank({ money: { amount: 500 }, start: "2026-12-01" });
  const jan = add(dec, JAN);
  assert.deepEqual(itemAt(jan, JAN).money, { amount: 500 });
  const cleared = put(jan, writeAt(jan, JAN, { money: undefined, start: undefined }));
  assert.ok(!itemAt(cleared, JAN).money && !itemAt(cleared, JAN).start);
  assert.deepEqual([itemAt(cleared, DEC).money, itemAt(cleared, DEC).start], [{ amount: 500 }, "2026-12-01"]);
});
test("다음 달에 「이번 달 전」을 줄여 적어 이미 센 수를 또 세게 할 수 없다", () => {
  const jan = put(bank(), writeAt(bank(), JAN, { qty: [{ label: "문항", before: 0, after: 2000, unit: "개" }] }));
  assert.equal(itemAt(jan, JAN).qty[0].before, 1000);
  assert.equal(itemAt(jan, DEC).qty[0].after, 1000);
});

test("그 달에 없던 성과와 연결은 그 달에 보이지 않는다. 나중에 지운 연결은 지운 달부터 사라진다", () => {
  const items = [bank(), bank({ id: "i2", month: JAN }), bank({ id: "i3", month: NOV })];
  assert.deepEqual(itemsAt(items, DEC).map((i) => i.id), ["i1", "i3"]);
  const link = (id: string, p: Partial<PerfLink>): PerfLink => ({ id, from: "i1", to: "i2", how: "", createdAt: 0, createdBy: "", ...p });
  const links = [link("old", {}), link("dec", { month: DEC }), link("jan", { month: JAN }), link("cut", { month: NOV, until: DEC })];
  const seen = (m: string) => linksAt(links, m).map((l) => l.id);
  assert.deepEqual([seen(NOV), seen(DEC), seen(JAN)], [["old", "cut"], ["old", "dec", "cut"], ["old", "dec", "jan"]]);
});
test("다음 달의 심사 진행 · 이의 · 판단은 앞 달 화면에 나오지 않는다", () => {
  const i = bank({ jobs: { [JAN]: { step: "judge", month: JAN, startedAt: 0, updatedAt: 0, done: [] } }, objections: [{ id: "o", month: JAN, at: 0, by: "b", kind: "share", text: "", status: "open" }], months: { [DEC]: {}, [JAN]: {} } as unknown as PerfItem["months"] });
  assert.deepEqual([itemAt(i, DEC).job, itemAt(i, DEC).objections.length, Object.keys(itemAt(i, DEC).months)], [undefined, 0, [DEC]]);
  assert.deepEqual([itemAt(i, JAN).job?.step, itemAt(i, JAN).objections.length, Object.keys(itemAt(i, JAN).months)], ["judge", 1, [DEC, JAN]]);
});

test("같은 이름으로 이미 센 수를 다시 적으면 막고, 이어서 적은 것과 다른 것을 센 수는 막지 않는다", () => {
  const rows = [bank()];
  const more = (before: number, after: number, p: Partial<ItemBody> = {}) => recounted({ root: "문제은행", type: "asset", qty: [{ label: "문항", before, after, unit: "개" }], ...p }, rows);
  assert.match(more(0, 1000) ?? "", /성과 1 .*이미 1,000개까지/);
  assert.match(more(500, 1500) ?? "", /이미 1,000개까지/);
  assert.equal(more(1000, 2000), undefined);
  assert.equal(more(0, 1000, { qty: [{ label: "지문", before: 0, after: 1000, unit: "개" }] }), undefined);
  assert.equal(more(0, 1000, { root: "단어장" }), undefined);
  assert.equal(recounted({ root: "문제은행", type: "asset", qty: bank().qty }, rows, "i1"), undefined, "자기 자신과는 견주지 않는다");
  // 이어 온 성과는 처음 센 데부터 지금까지를 센 것으로 본다
  const long = [add(bank(), JAN, { qtyAfter: 1500 })];
  assert.match(recounted({ root: "문제은행", type: "asset", qty: [{ label: "문항", before: 0, after: 900, unit: "개" }] }, long) ?? "", /이미 1,500개까지/);
});
test("두 사람이 번갈아 이어 올린 수는 서로의 구간 사이에 들어가도 막지 않는다", () => {
  const q = (before: number, after: number) => [{ label: "문항", before, after, unit: "개" }];
  const jan = add(bank(), JAN);
  const mine = put(jan, writeAt(jan, JAN, { qty: q(2000, 3000) }));
  const theirs = (before: number, after: number) => recounted({ root: "문제은행", type: "asset", qty: q(before, after) }, [mine]);
  assert.equal(theirs(1000, 2000), undefined);
  assert.equal(theirs(3000, 3500), undefined);
  assert.match(theirs(1000, 2100) ?? "", /이미 3,000개까지 .*「3,000개 → 4,100개」/);
  assert.match(theirs(0, 500) ?? "", /이미 3,000개까지/);
});

test("앞 달에 매출로 센 장부의 계약은 다음 달에 바꿔 끼우지 못한다 — 앞 달을 고치면 뒤 달도 함께 바뀐다", () => {
  const judged = (type: string) => ({ verdict: { type } }) as unknown as PerfItem["months"][string];
  const sale = bank({ type: "sales", qty: [], money: { amount: 3e6, projectId: "P1" }, months: { [DEC]: judged("sales") } });
  assert.equal(itemAt(sale, DEC).bound, undefined, "그 달에 처음 센 것은 고칠 수 있다");
  const jan = { ...add(sale, JAN), months: { [DEC]: judged("sales"), [JAN]: judged("sales") } };
  assert.equal(itemAt(jan, JAN).bound, "P1");
  // 앞 달에 잘못 이은 것을 앞 달에서 고치면, 뒤 달 내용과 묶인 계약이 함께 바뀐다
  const fixed = put(jan, writeAt(jan, DEC, { money: { amount: 3e6, projectId: "P2" } }));
  assert.deepEqual([itemAt(fixed, JAN).money?.projectId, itemAt(fixed, JAN).bound], ["P2", "P2"]);
  // 제안으로만 센 것은 이번 달에 계약을 이을 수 있다
  assert.equal(itemAt({ ...add(sale, JAN), months: { [DEC]: judged("scout") } }, JAN).bound, undefined);
});
test("끝난 날이 그 달보다 앞인데 그 달에 처음 올린 일을 알아본다", () => {
  assert.equal(isLate({ month: JAN, end: "2026-12-20" }, JAN), true);
  assert.equal(isLate({ month: JAN, end: "2027-01-03" }, JAN), false);
  assert.equal(isLate({ month: DEC, end: "2026-12-20" }, JAN), false, "앞 달에 올린 것을 이어 보는 것은 늦은 등록이 아니다");
  assert.equal(isLate({ month: JAN }, JAN), false);
});
test("앞 달을 말일 전에 확정하면 다음 달은 확정한 다음 날부터, 아니면 1일부터 센다", () => {
  const closed = (iso: string) => sinceOf(JAN, { closed: { at: Date.parse(iso) } as MonthDoc["closed"] });
  assert.equal(sinceOf(JAN), "2027-01-01");
  assert.equal(sinceOf(JAN, {}), "2027-01-01");
  assert.equal(closed("2026-12-28T10:00:00+09:00"), "2026-12-29");
  assert.equal(closed("2026-12-31T23:59:00+09:00"), "2027-01-01");
  assert.equal(closed("2027-01-05T10:00:00+09:00"), "2027-01-01");
  // 한국 시각으로 센다 — 30일 0시 30분은 세계 시각으로는 아직 29일이다
  assert.equal(closed("2026-12-30T00:30:00+09:00"), "2026-12-31");
  assert.equal(isLate({ month: JAN, end: "2026-12-30" }, JAN, "2026-12-29"), false);
  assert.equal(isLate({ month: JAN, end: "2026-12-28" }, JAN, "2026-12-29"), true);
});

test("내용의 지문은 적힌 것이 바뀔 때만 바뀐다 — 확인이나 빈 칸은 상관없다", () => {
  const was = bodyPrint(bank());
  assert.equal(bodyPrint(bank({ confirms: {}, start: undefined, money: undefined })), was);
  assert.equal(bodyPrint({ ...bank(), money: null } as unknown as PerfItem), was);
  assert.notEqual(bodyPrint(bank({ summary: "문제 1,001개를 만들었습니다." })), was);
  assert.notEqual(bodyPrint(bank({ people: [{ id: "a", did: "출제", claim: 71 }, { id: "b", did: "검수", claim: 29 }] })), was);
});
test("근거를 더한 것만 다른 사람의 확인을 지우지 않는다", () => {
  const more = [...bank().evidence, { id: "e2", label: "검수표" }];
  assert.equal(onlyProofs(bank(), bank({ evidence: more })), true);
  assert.equal(onlyProofs(bank(), bank({ evidence: [] })), false);
  assert.equal(onlyProofs(bank(), bank({ evidence: [{ id: "e1", label: "이름을 바꾼 표" }] })), false);
  assert.equal(onlyProofs(bank(), bank({ evidence: more, title: "커진 문제은행" })), false);
});
test("「보았습니다」는 달마다 따로 둔다 — 12월 내용을 본 것이 1월 내용을 본 것이 되지 않는다", () => {
  const dec = bank({ seen: { [seenKey(DEC, "c")]: { at: 1, print: 11 } } });
  const jan = add(dec, JAN);
  assert.deepEqual(itemAt(jan, DEC).seen, { c: { at: 1, print: 11 } });
  assert.deepEqual(itemAt(jan, JAN).seen, {});
  // 1월에 손대지 않았으면 1월 화면에 보이는 것은 12월 내용이다
  assert.deepEqual(itemAt(dec, JAN).seen, { c: { at: 1, print: 11 } });
});

test("무작위로 고치고 덧붙여도: 앞 달은 그대로, 수는 이어지고, 몫의 합은 100, 빈 칸이 끼지 않는다", () => {
  const roll = dice(7);
  const rnd = (n: number) => Math.floor(roll() * n);
  for (let round = 0; round < 300; round++) {
    let i = bank();
    for (let step = 0; step < 8; step++) {
      const month = [DEC, JAN, FEB][rnd(3)];
      const kept = [DEC, JAN, FEB].filter((m) => m < month).map((m) => [m, JSON.stringify(bodyAt(i, m))]);
      const now = itemAt(i, month).qty[0];
      if (rnd(2)) i = add(i, month, { who: ORDER.filter(() => rnd(2)).concat("a").filter((x, n, all) => all.indexOf(x) === n).sort(), qtyAfter: now.after + rnd(400) });
      else if (month >= i.month && itemAt(i, month).at === month) i = put(i, writeAt(i, month, rnd(2) ? { title: `제목 ${rnd(99)}` } : { qty: [{ ...now, after: now.before + rnd(900) + 1 }], money: rnd(2) ? { amount: rnd(1000) } : undefined }));
      kept.forEach(([m, was]) => assert.equal(JSON.stringify(bodyAt(i, m)), was, `${month} 을 고쳤는데 ${m} 이 바뀜`));
      let before = 0;
      for (const m of [DEC, JAN, FEB]) {
        const v = itemAt(i, m);
        assert.ok(v.at! <= m);
        assert.ok(v.qty[0].before >= before || m === DEC, `${m}: 이번 달 전 ${v.qty[0].before} < 지난달까지 ${before}`);
        assert.equal(v.people.reduce((n, p) => n + p.claim, 0) + v.other, 100);
        assert.ok(!Object.values(v).includes(null as never), "빈 칸이 null로 남음");
        before = v.qty[0].after;
      }
    }
  }
});
