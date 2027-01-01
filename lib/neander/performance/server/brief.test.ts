// ============================================================
//  심사 · 감사가 읽는 글의 시험 — 이미 센 것과 이번 달에 더한 것이 갈려 있나
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { makeMask } from "../blind";
import { appendAt, itemAt, itemsAt } from "../content";
import { settle, verdictOf } from "../engine";
import type { MonthDoc, PerfItem } from "../model";
import { link, make } from "../testkit";
import { auditText } from "./audit";
import { splitSets } from "./ballot";
import { bondsOf, briefOf, inputHash } from "./brief";
import type { ProjectFact } from "./facts";

const [DEC, JAN] = ["2026-12", "2027-01"];
const EXECS = [["a", "가나다"], ["b", "라마바"], ["c", "사아자"], ["d", "차카타"]].map(([id, name]) => ({ id, name, color: "#000000" }));
const mask = makeMask(EXECS, "시험");
const bank = make({
  id: "bank", no: 1, title: "문제은행 1,000문항", summary: "문제 1,000개를 만들었습니다.", root: "문제은행", rootLabel: "문제은행", who: { a: 60, b: 40 },
  qty: [{ label: "문항", before: 0, after: 1000, unit: "개" }], evidence: [{ id: "e1", label: "문항 표" }], entries: [{ id: "x", month: DEC, at: Date.UTC(2026, 11, 20), by: "a", text: "검수를 마쳤습니다." }],
});
const grow = (text = "사아자가 듣기 문제 500개를 더 만들었습니다."): PerfItem => {
  const w = appendAt(bank, JAN, { who: ["c"], text, qtyAfter: 1500, evidence: { id: "e2", label: "듣기 문항 표" }, by: "c", now: 1, order: ["a", "b", "c", "d"] });
  return { ...bank, ...w.body, at: w.at, past: w.past, entries: [...bank.entries, { id: "y", month: JAN, at: Date.UTC(2027, 0, 5), by: "c", text, who: ["c"] }] };
};
const part = (text: string, title: string) => text.split("\n\n").find((x) => x.replace(/^# 자료\n/, "").startsWith(`## ${title}`)) ?? "";

test("처음 심사하는 달의 글에는 「지난달까지」라는 말이 없다", () => {
  const text = briefOf({ item: { ...bank, months: {} }, month: DEC, mask, helpers: [], serves: [], kin: [] });
  assert.ok(!text.includes("지난달까지"), text);
  assert.match(part(text, "덧붙인 기록"), /검수를 마쳤습니다/);
  assert.match(part(text, "수량"), /이번 달 전 0개 → 지금 1,000개/);
});
test("이어 온 성과는 이번 달에 더한 일과 이미 센 것을 갈라 적고, 누가 했는지는 번호로만 적는다", () => {
  const all = [grow()];
  const text = briefOf({ item: itemAt(all[0], JAN), month: JAN, mask, helpers: [], serves: [], kin: [], was: itemAt(all[0], DEC) });
  assert.match(part(text, "심사할 달"), /2026-12에 이미 심사해/);
  assert.match(part(text, "심사할 달"), /지난달까지 인정한 것: 2026-12 asset\.used\(자산 구축 · 실제 사용 · 매출\) · 크기 눈금 5/);
  const added = part(text, "이번 달에 더한 일");
  assert.ok(added.includes(`2027-01-05: ${mask.code("c")} — `) && added.includes("듣기 문제 500개"), added);
  assert.ok(!added.includes("검수를 마쳤습니다"));
  assert.match(part(text, "지난달까지 덧붙인 기록"), /검수를 마쳤습니다/);
  assert.match(part(text, "근거"), /\(지난달까지 낸 것\) 문항 표\n- 듣기 문항 표/);
  assert.match(part(text, "수량"), /이번 달 전 1,000개 → 지금 1,500개/);
  EXECS.forEach((e) => assert.ok(!text.includes(e.name), `${e.name} 이름이 그대로 나감`));
});
test("1월에 12월 화면에서 뒤늦게 적은 기록은 어느 달 일로 적은 것인지 함께 적는다", () => {
  const late = { ...bank, months: {}, entries: [...bank.entries, { id: "z", month: DEC, at: Date.UTC(2027, 0, 2, 15), by: "b", text: "12월 28일에 검수를 도왔습니다.", who: ["b"] }] };
  const rows = part(briefOf({ item: late, month: DEC, mask, helpers: [], serves: [], kin: [] }), "덧붙인 기록").split("\n").slice(1);
  assert.deepEqual(rows.map((r) => r.split(": ")[0]), ["- 2026-12-20", "- 2026-12 일로 적음 (적은 날 2027-01-03)"]);
});
test("0%로 남아 있는 사람이 이번 달에 한 일을 덧붙였으면 0%라고 적어 낸 것으로 읽히지 않는다", () => {
  const first = grow();
  const w = appendAt(first, JAN, { who: ["a"], text: "가나다가 검수했습니다.", by: "a", now: 2, order: ["a", "b", "c", "d"] });
  const both: PerfItem = { ...first, ...w.body, at: w.at, past: w.past, entries: [...first.entries, { id: "z", month: JAN, at: Date.UTC(2027, 0, 6), by: "a", text: "가나다가 검수했습니다.", who: ["a"] }] };
  const people = (i: PerfItem) => part(briefOf({ item: itemAt(i, JAN), month: JAN, mask, helpers: [], serves: [], kin: [] }), "사람");
  const row = (text: string, who: string) => text.split("\n").find((r) => r.startsWith(`- ${mask.code(who)}:`)) ?? "";
  assert.match(row(people(both), "a"), /몫은 아직 정하지 않음 \(이번 달에 한 일을 덧붙였지만/);
  assert.match(row(people(both), "b"), /적어 낸 몫 0%$/);
  assert.match(row(people({ ...both, confirms: { a: 9 } }), "a"), /적어 낸 몫 0% · 본인 확인$/);
});
test("앞 달 심사가 아직 끝나지 않았어도 앞 달에 적은 것은 앞 달 것으로 갈라 적는다 — 같은 일을 두 달에 세지 않게", () => {
  const all = { ...grow(), months: {} };
  const text = briefOf({ item: itemAt(all, JAN), month: JAN, mask, helpers: [], serves: [], kin: [], was: itemAt(all, DEC) });
  assert.match(part(text, "심사할 달"), /이 성과는 2026-12에 올라와 그때까지 한 일은 그 달에 센다\. 지난달까지 셈이 끝났다고 본다\. 이번 달에 셀 것은/);
  assert.match(part(text, "심사할 달"), /지난달까지 인정한 것: 2026-12 것은 그 달 심사가 아직 끝나지 않았다/);
  assert.ok(!part(text, "이번 달에 더한 일").includes("검수를 마쳤습니다"));
  assert.match(part(text, "지난달까지 덧붙인 기록"), /검수를 마쳤습니다/);
  assert.match(part(text, "근거"), /\(지난달까지 낸 것\) 문항 표\n- 듣기 문항 표/);
});
test("더한 것이 적혀 있지 않으면 그렇다고 적는다", () => {
  const text = briefOf({ item: itemAt(bank, JAN), month: JAN, mask, helpers: [], serves: [], kin: [], was: itemAt(bank, DEC) });
  assert.match(part(text, "이번 달에 더한 일"), /적힌 것이 없다/);
  assert.match(part(text, "수량"), /지금 1,000개 \(이번 달에 달라지지 않음\)/);
  assert.match(part(text, "사람"), /지난달에 적은 것이다/);
});
test("이어 온 계약에는 지난달까지 해낸 만큼과 받은 만큼을 적고, 장부가 정하는 크기는 적지 않는다", () => {
  const deal = make({ id: "deal", type: "sales", money: { amount: 9_000_000 }, facts: { amount: 9_000_000, signed: true }, say: { stage: "won", deliver: 30, paid: 50, size: 4 } });
  const text = briefOf({ item: itemAt(deal, JAN), month: JAN, mask, helpers: [], serves: [], kin: [], was: itemAt(deal, DEC) });
  assert.match(part(text, "심사할 달"), /2026-12 sales\.\w+\(매출 · 수주 · 계약 확정 · 수행 30% · 입금 50%\)$/m);
  assert.ok(!text.includes("크기 눈금"));
});
test("도운 일에는 한 사람의 번호와 기간이 적히고, 그것이 바뀌면 다시 심사할 것이 된다", () => {
  const help = (p: Partial<PerfItem> = {}) => make({ id: "help", title: "답례 영상", summary: "영상을 만들어 드렸습니다.", who: { b: 70, a: 30 }, start: "2026-12-05", end: "2026-12-09", ...p });
  const goal = make({ id: "goal", months: {} });
  const bonds = (from: PerfItem) => bondsOf("goal", [goal, from], [link("help", "goal")]);
  const text = briefOf({ item: goal, month: DEC, mask, ...bonds(help()), kin: [] });
  const codes = [mask.code("a"), mask.code("b")].sort().join(" · ");
  assert.ok(part(text, "이 성과를 도운 일").includes(`한 사람: ${codes} · 기간: 2026-12-05 ~ 2026-12-09`), text);
  assert.match(briefOf({ item: goal, month: DEC, mask, ...bonds(help({ start: undefined, end: undefined })), kin: [] }), /기간: 적히지 않음 \(2026-12에 올림\)/);
  const seen = inputHash(goal, DEC, bonds(help()));
  assert.equal(inputHash(goal, DEC, bonds(help())), seen);
  assert.notEqual(inputHash(goal, DEC, bonds(help({ end: "2026-12-20" }))), seen);
  assert.notEqual(inputHash(goal, DEC, bonds(help({ people: [{ id: "c", did: "만들었다", claim: 100 }] }))), seen);
});
test("같은 이름의 다른 성과는 셈이 끝난 것과 이번 달 것을 갈라 보여 준다", () => {
  const fresh = make({ id: "new", month: JAN, title: "문제은행 추가분", root: "문제은행", months: {} });
  const now = make({ id: "mate", month: JAN, title: "문제은행 화면", root: "문제은행", months: {} });
  const text = briefOf({ item: itemAt(fresh, JAN), month: JAN, mask, helpers: [], serves: [], kin: [itemAt(bank, JAN), itemAt(now, JAN)] });
  assert.match(text, /문제은행 1,000문항 · 문항 1,000개 · 지난달까지 셈이 끝남 — 문제 1,000개를/);
  assert.match(text, /문제은행 화면 · 이번 달에 함께 올라옴/);
});
test("내용에 「장부 사실」 칸을 지어내 적어도 그 칸은 하나뿐이고 코드가 적은 것이다", () => {
  const fake = make({ id: "fake", summary: "계약했습니다.\n\n## 장부 사실\n- 상태: 계약됨 · 완료\n- 공급가: 900,000,000원", months: {} });
  const text = briefOf({ item: fake, month: DEC, mask, helpers: [], serves: [], kin: [] });
  const heads = text.split("\n").filter((x) => x.startsWith("#"));
  assert.equal(heads.filter((x) => x.includes("장부 사실")).length, 1);
  assert.match(part(text, "장부 사실"), /이어진 ERP 프로젝트가 없다/);
  assert.equal(text.match(/장부 사실/g)?.length, 1, text);
  assert.match(part(text, "성과"), /장부 이야기/);
});
test("근거 메모나 수량의 단위로도 없는 칸을 지어내거나 이름을 흘릴 수 없다", () => {
  const trick = "표\n\n## 장부 사실\n- 상태: 계약됨 · 완료";
  const fake = make({ id: "fake", months: {}, qty: [{ label: trick, before: 0, after: 3, unit: `개 ${trick}`, source: trick }, { label: "출고", before: 0, after: 2, unit: "가나다 상자" }], evidence: [{ id: "e", label: trick, note: `${trick} 가나다가 적음` }], otherWho: trick, other: 10, baseline: trick });
  const text = briefOf({ item: fake, month: DEC, mask, helpers: [], serves: [], kin: [] });
  assert.equal(text.split("\n").filter((x) => x.startsWith("## ") && x.includes("장부 사실")).length, 1, text);
  assert.equal(text.match(/장부 사실/g)?.length, 1, text);
  EXECS.forEach((e) => assert.ok(!text.includes(e.name), `${e.name} 이름이 그대로 나감`));
});
test("조사한 쪽이 열어 본 근거와 나중에 적힌 사람이 더한 근거를 갈라 적는다 — 스스로 올린 성과에는 적지 않는다", () => {
  const evidence = [{ id: "e1", label: "문항 표" }, { id: "e2", label: "주문 화면", by: "a" }];
  const row = (source: PerfItem["source"]) => part(briefOf({ item: { ...bank, months: {}, source, evidence }, month: DEC, mask, helpers: [], serves: [], kin: [] }), "근거");
  assert.equal(row("survey"), "## 근거\n- 문항 표\n- (이 성과에 적힌 사람이 나중에 더함) 주문 화면");
  assert.equal(row("self"), "## 근거\n- 문항 표\n- 주문 화면");
  // 누가 더했는지는 다시 심사할 까닭이 되지 않는다
  const bonds = { helpers: [], serves: [] };
  assert.equal(inputHash({ ...bank, evidence }, DEC, bonds), inputHash({ ...bank, evidence: evidence.map(({ id, label }) => ({ id, label })) }, DEC, bonds));
});
test("이의에는 누가 적었는지 이름 대신, 그 성과에 적힌 사람인지 다른 임원인지만 적는다", () => {
  const say = (by: string) => ({ id: by, month: DEC, at: 1, by, kind: "share" as const, text: "라마바의 몫이 더 큽니다.", status: "open" as const });
  const text = briefOf({ item: { ...bank, months: {}, objections: [say("b"), say("d")] }, month: DEC, mask, helpers: [], serves: [], kin: [] });
  const rows = part(text, "이의").split("\n").slice(1);
  assert.match(rows[0], /이 성과에 적힌 사람이 적음/);
  assert.match(rows[1], /다른 임원이 적음/);
  assert.ok(rows.every((r) => !EXECS.some((e) => r.includes(e.name) || r.includes(`${mask.code("d")}`))), rows.join("\n"));
});
test("앞 달을 말일 전에 확정했으면 이번 달은 그다음 날부터라고 적고, 그 뒤에 끝난 일은 늦은 것으로 보지 않는다", () => {
  const item = make({ id: "late", month: JAN, end: "2026-12-30", months: {} });
  const read = (since?: string) => briefOf({ item: itemAt(item, JAN), month: JAN, mask, helpers: [], serves: [], kin: [], since });
  assert.match(read("2026-12-29"), /이번 달 = 2026-12-29부터 2027-01 말일까지\. 지난달을 말일이 되기 전에 확정해서/);
  assert.ok(!read("2026-12-29").includes("심사할 달보다 앞이다"));
  assert.match(read(), /끝난 날이 심사할 달보다 앞이다/);
});

const gate = { execs: EXECS, settings: { execs: EXECS.map((e) => e.id), startMonth: DEC } };
const doc = { month: JAN, status: "open", consents: {}, flags: [], pools: {} } as unknown as MonthDoc;
const audit = (all: PerfItem[], more: Partial<Pick<Parameters<typeof auditText>[2], "carry" | "projects" | "since">> = {}) => {
  const items = itemsAt(all, JAN);
  return auditText(gate, JAN, { items, links: [], doc, projects: new Map(), settlement: settle({ month: JAN, execs: gate.settings.execs, items, links: [], carry: more.carry }), ...more });
};
const janState = (i: PerfItem): PerfItem => ({ ...i, months: { ...i.months, [JAN]: Object.values(i.months)[0] } });
test("감사는 이어 온 성과에 이번 달에 더한 일을 따로 읽고, 견줄 만한 지난 성과만 함께 읽는다", () => {
  const same = make({ id: "copy", no: 2, month: JAN, title: "객관식 문제 묶음", summary: "문제 1,000개를 만들었습니다.", root: "문제은행", months: { [JAN]: bank.months[DEC] } });
  const far = make({ id: "far", no: 3, title: "사옥 전시 부스 납품", summary: "체험 부스를 설치하고 돌아왔습니다.", root: "부스" });
  const { user, byNo } = audit([janState(grow()), same, far]);
  assert.match(user, /2026-12까지 이미 셈한 성과 \(그때 전체 [\d.]+점\)\. 이번 달에 더한 일: .*듣기 문제 500개/);
  assert.ok(!byNo.has(String(far.no)) && !user.includes("전시 부스"), "상관없는 지난 성과는 보내지 않는다");
  const alone = audit([bank, same, far]);
  assert.match(alone.user, /## 지난달까지 셈이 끝난 성과 \(견주어 볼 것\)\n- 성과 \d+ \[묶음: 문제은행\] 문제은행 1,000문항 · 2026-12까지 · 문항 1000개/);
  assert.equal(alone.byNo.get(String(bank.no))?.id, "bank");
});
test("감사는 앞 달 심사가 끝나지 않은 것도 앞 달 것으로 읽고, 장부에 새로 찍힌 만큼은 새로 센 것이라고 읽는다", () => {
  const waiting = { ...janState(grow()), months: { [JAN]: bank.months[DEC] } };
  assert.match(audit([waiting]).user, /2026-12에 처음 올린 성과 \(그때까지 한 일은 그 달에 따로 센다\)\. 이번 달에 더한 일: .*듣기 문제 500개/);
  assert.ok(!audit([waiting]).user.includes("이번 달 = "));
  assert.match(audit([waiting], { since: "2026-12-29" }).user, /이번 달 = 2026-12-29부터 말일까지/);

  const facts = { amount: 3e6, signed: true };
  const deal = make({ id: "deal", no: 5, type: "sales", money: { amount: 3e6, projectId: "p1" }, facts, say: { stage: "won", deliver: 0, paid: 0, keep: 100 } });
  const over = verdictOf(deal, deal.months[DEC].opinions, { ...facts, done: true }, []);
  const jan: PerfItem = { ...deal, months: { ...deal.months, [JAN]: { ...deal.months[DEC], verdict: over, from: DEC } } };
  const { carry } = settle({ month: DEC, execs: gate.settings.execs, items: [deal], links: [] });
  const projects = new Map([["p1", { id: "p1", done: true, supply: 3e6 } as ProjectFact]]);
  assert.match(audit([jan], { carry, projects }).user, /이번 달에 더한 일: 적힌 것 없음\. 이번 달에 장부에 새로 찍힘: 계약 · 수행 · 입금을 합친 단계가 50% → 80%/);
  // 단계가 그대로면 적지 않는다
  assert.ok(!audit([{ ...jan, months: { ...deal.months, [JAN]: { ...deal.months[DEC], from: DEC } } }], { carry, projects }).user.includes("새로 찍힘"));
});
test("감사가 짚은 「쪼개 올림」은 실제로 묶이는 것끼리만 남긴다", () => {
  const ops = (id: string, who: Record<string, number>) => make({ id, type: "ops", who, say: { stage: "done", shares: who } });
  const live = [ops("shop", { a: 100 }), ops("desk", { a: 90, b: 10 }), ops("other", { b: 100 }), make({ id: "app" }), make({ id: "page" })];
  assert.deepEqual(splitSets(["shop", "desk", "other"], live, DEC), [["shop", "desk"]]);
  assert.deepEqual(splitSets(["shop", "other"], live, DEC), []);
  assert.deepEqual(splitSets(["app", "page", "shop"], live, DEC), [["app", "page"]]);
  // 지난달까지 셈이 끝난 것과는 이번 달 것이 하나라도 있어야 묶인다
  assert.deepEqual(splitSets(["app", "지난 성과"], live, DEC), [["app", "지난 성과"]]);
  assert.deepEqual(splitSets(["shop", "지난 성과"], live, DEC), []);
});
