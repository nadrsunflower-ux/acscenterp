// ============================================================
//  클로드 코드가 적어 온 원고의 시험 — 맞지 않는 것을 올리기 전에 잡고, 무엇을 고칠지 말해 주는가 (실제 저장소는 쓰지 않는다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { NEANDER_COL } from "@/lib/neander/collections";
import { emptyMonth, type Gate } from "../store";
import { storeOf, type Data, type Row as Doc } from "../teststore";
import type { PerfItem } from "../../model";
import { make } from "../../testkit";
import { DRAFT_MAX, inputOf, makeDraft, type SentItem } from "./draft";
import { INTRO, PROMPTS, lastDay, promptText } from "./guide";
import { TOOLS } from "./tools";
import { misfits } from "./protocol";
import { findItem, itemsIn, monthFor, personOf, type World } from "./world";

const EXECS = [["a", "가나다"], ["b", "라마바"], ["c", "사아자"], ["d", "차카타"]].map(([id, name]) => ({ id, name, color: "" }));
const gate: Gate = { me: { ...EXECS[0], email: "", via: "cc" }, execs: EXECS, settings: { execs: EXECS.map((e) => e.id), startMonth: "2026-12" } as Gate["settings"] };
const bank = make({ id: "bank", no: 12, title: "영어 문제은행 문항 만들기", summary: "수능 영어 문항을 만들어 문제은행에 넣었다", root: "문제은행", rootLabel: "문제은행", who: { a: 60, b: 40 }, createdBy: "a", qty: [{ label: "문항", before: 0, after: 160000, unit: "개" }] });
const held = make({ id: "held", no: 13, title: "행사 포토부스 운영", summary: "이틀 동안 포토부스 두 대를 운영했다", who: { c: 100 }, createdBy: "c", type: "sales", biz: "exp", money: { amount: 0, projectId: "p1" } });
const gone = make({ id: "gone", no: 14, title: "잘못 올린 것", void: { at: 1, by: "a", reason: "두 번 올림" } } as Partial<PerfItem>);
const setup = (more: Partial<World> = {}) => {
  const data: Data = { [NEANDER_COL.finProjects]: { p1: { code: "PJ-2612-01", name: "가을 행사" }, p2: { code: "PJ-2612-02", name: "겨울 행사" } } };
  const w: World = { db: storeOf(data), gate, site: "https://erp.example", today: "2027-01-05", items: [bank, held, gone], links: [], months: [], open: ["2027-01", "2026-12"], home: "2026-12", ...more };
  return { w, data, kept: () => Object.entries(data[NEANDER_COL.perfDrafts] ?? {}).map(([id, d]) => ({ id, ...d, lines: JSON.parse(String(d.lines)) as ({ month: string; input: { people: { id: string; claim: number }[]; money?: Doc } } | null)[] })) };
};
const item = (p: Partial<SentItem> = {}): SentItem => ({
  title: "교육 사이트 첫 화면 새로 만들기", summary: "강의 상품을 한눈에 보이게 첫 화면을 다시 짜서 배포했다", biz: "edu", type: "asset", start: "2026-12-20", end: "2026-12-29",
  people: [{ name: "나", did: "화면을 설계하고 만들었다", share: 100 }], evidence: [{ label: "배포 주소", url: "https://edu.example/" }], ...p,
});
const told = async (items: SentItem[], adds: Parameters<typeof makeDraft>[2] = [], more: Partial<World> = {}) => { const s = setup(more); return { text: await makeDraft(s.w, items, adds), ...s }; };

test("맞게 적은 것은 일이 끝난 달의 원고로 보관하고, 무엇을 올릴지 보여 준다", async () => {
  const { text, kept } = await told([item(), item({ title: "겨울 행사 계약", summary: "겨울 행사를 제안해 계약했다", biz: "exp", type: "sales", contract: "pj-2612-02", end: "2027-01-03", people: [{ name: "가나다", did: "제안", share: 30 }, { name: "라마바 님", did: "계약", share: 50 }], other: { share: 20, who: "촬영 업체가 시연 촬영" } })]);
  const [k] = kept();
  assert.match(text, new RegExp(`^원고 ${k.id} — 2건을 올릴 수 있습니다\\. 아직 올라가지 않았습니다\\.`));
  assert.ok(text.includes("1. 새 성과 「교육 사이트 첫 화면 새로 만들기」 (12월") && text.includes("· 가나다 100% · 근거 1개)"), text);
  assert.ok(text.includes("· 가나다 30% · 라마바 50% · 네 사람 밖 20%"), text);
  assert.deepEqual(k.lines.map((l) => l!.month), ["2026-12", "2027-01"], "올리는 날이 아니라 끝난 날의 달이다");
  assert.deepEqual(k.lines[1]!.input.people.map((p) => [p.id, p.claim]), [["a", 30], ["b", 50]]);
  assert.equal(k.lines[1]!.input.money!.projectId, "p2", "코드를 소문자로 적어도 찾는다");
});
test("틀린 줄만 까닭을 붙여 돌려주고 나머지는 올릴 수 있다", async () => {
  const bad: [Partial<SentItem>, RegExp][] = [
    [{ people: [{ name: "나", did: "만듦", share: 80 }] }, /100/], [{ end: "2027-01-09" }, /아직 오지 않은 날입니다/], [{ end: "2026-11-30", start: "2026-11-01" }, /12월에 한 일부터 셉니다/], [{ end: "2026-12-32" }, /2026-12-31처럼/],
    [{ people: [{ name: "홍길동", did: "도움", share: 100 }] }, /「홍길동」은 임원 네 사람.*other 에 적어 주세요/], [{ people: [{ name: "나", did: "가", share: 50 }, { name: "가나다", did: "나", share: 50 }] }, /두 번 적혀/],
    [{ contract: "PJ-9999-99" }, /장부에 「PJ-9999-99」 계약이 없습니다/], [{ type: "sales", contract: "PJ-2612-01" }, /이미 성과 13 「행사 포토부스 운영」에 있습니다/],
    [{ title: bank.title, summary: bank.summary }, /성과 12 「영어 문제은행 문항 만들기」와 거의 같습니다/], [{ helps: [{ to: 99, how: "썼다" }] }, /성과 99번이 없습니다/], [{ helps: [{ to: 14, how: "썼다" }] }, /뺀 성과입니다. 까닭: 두 번 올림/],
    [{ helps: [{ to_new: 1, how: "썼다" }] }, /다른 줄 번호/], [{ helps: [{ how: "썼다" }] }, /가운데 하나가 있어야/], [{ title: "가".repeat(300) }, /자/],
  ];
  for (const [p, why] of bad) {
    const { text, kept } = await told([item(p), item({ title: "따로 만든 가격표", summary: "상품마다 값을 정리해 표로 만들었다" })]);
    assert.match(text.split("\n")[1], /^1\. \[고쳐야 함\]/, text);
    assert.match(text.split("\n")[1], why);
    assert.deepEqual(kept()[0].lines.map((l) => !!l), [false, true], "맞는 줄은 보관한다");
  }
  const none = await told([item({ end: "내일" })]);
  assert.ok(none.text.startsWith("올릴 수 있는 것이 없습니다.") && !none.kept().length, "올릴 것이 없으면 원고를 만들지 않는다");
});
test("한 원고 안에서 겹치는 것도 잡는다 — 같은 일 · 같은 계약 · 같은 수", async () => {
  const two = await told([item(), item()]);
  assert.match(two.text, /2\. \[고쳐야 함\].*이 원고의 1번과 거의 같습니다/);
  const deal = { biz: "exp", type: "sales", contract: "PJ-2612-02" };
  const same = await told([item({ ...deal, title: "겨울 행사 제안", summary: "장소를 보고 제안서를 썼다" }), item({ ...deal, title: "포토부스 네 대 납품", summary: "기계를 나르고 사흘 운영했다" })]);
  assert.match(same.text, /2\. \[고쳐야 함\].*이 원고의 1번과 같은 계약입니다/);
  const count = { group: "낱말 카드", qty: [{ label: "낱말", before: 0, after: 3000, unit: "개" }] };
  const twice = await told([item({ ...count, title: "낱말 카드 천 장 더 만들기", summary: "표제어를 고르고 예문을 썼다" }), item({ ...count, title: "듣기용 단어장 화면 만들기", summary: "소리를 붙이고 넘겨 보는 화면을 짰다" })]);
  assert.match(twice.text, /2\. \[고쳐야 함\].*같은 수를 셌습니다/);
});
test("저장을 막지는 않지만 한 번 더 볼 것을 알린다", async () => {
  const { text } = await told([item({ evidence: [], type: "fund", people: [{ name: "차카타", did: "", share: 90 }], other: { share: 10 }, end: "2026-12-29" })]);
  for (const t of ["근거가 하나도 없습니다", "금액도 계약 코드도 없어", "누가 무엇을 했는지(other.who)가 비어", "차카타 님이 한 일(did)이 비어", "가나다 님의 이름이 없습니다", "끝난 날이 12월이라 12월 성과로"]) assert.ok(text.includes(t), `${t}\n${text}`);
  const near = await told([item({ title: "영어 문제은행 문항 더 만들기", summary: "수능 영어 문항을 더 만들어 문제은행에 넣고 해설을 붙였다", group: "문제은행" })]);
  assert.match(near.text, /성과 12 「영어 문제은행 문항 만들기」와 비슷합니다.*adds 로 덧붙여/);
  assert.match(near.text, /묶음 「문제은행」에 이미 있는 성과와 함께 한 번에 잽니다: 성과 12/);
  const helped = await told([item({ helps: [{ to: 12, how: "첫 화면에서 문제은행을 보여 주었다" }, { to_text: "학원과 맺을 계약", how: "화면을 보고 연락이 왔다" }] })]);
  assert.match(helped.text, /성과 12 「영어 문제은행 문항 만들기」, 「학원과 맺을 계약」을 도왔다고 잇습니다\. 심사가 인정하면 그쪽 점수 일부가 이 성과로 옵니다\. 실제로 이어진 일인지 사용자에게 물어봐 주세요\./);
});
test("덧붙이기 — 지금 전체 수를 적었는지, 그 성과에 있는 사람인지 본다", async () => {
  const add = (p: object) => told([], [{ no: 12, date: "2027-01-04", text: "문항 천 개를 더 넣었다", ...p }]);
  assert.match((await add({ qty_after: 161000 })).text, /1\. 성과 12 「영어 문제은행 문항 만들기」에 덧붙임 \(1월\) — 문항 천 개를 더 넣었다/);
  assert.match((await add({ qty_after: 1000 })).text, /이미 160,000개입니다. qty_after 에는 더한 수가 아니라 지금 전체 수/);
  assert.match((await add({ no: 13, qty_after: 3 })).text, /수량이 적혀 있지 않아/);
  assert.match((await add({ no: 77 })).text, /성과 77번이 없습니다/);
  assert.match((await add({ text: "넣음" })).text, /무엇을 더 했는지/);
  const mine = await add({});
  assert.match(mine.text, /1월에 처음 덧붙이는 것이라 1월 몫을 이 일을 한 사람끼리 새로 나눕니다: 가나다 100% · 라마바 0%\. 함께 한 임원이 있으면 people 에 모두 적고/);
  assert.ok(!mine.text.includes("이름이 없는 성과입니다"), mine.text);
  assert.match((await add({ date: "2026-12-30" })).text, /몫은 지금 적힌 대로 둡니다: 가나다 60% · 라마바 40%\.[\s\S]*한 날이 12월이라 12월에 더해집니다/);
  const other = (await add({ no: 13, people: ["나", "라마바"] })).text;
  for (const t of ["가나다 님의 이름이 없는 성과입니다. 덧붙이면 함께 한 사람으로 들어갑니다.", "새로 나눕니다: 가나다 100% · 사아자 0%", "people 은 쓰지 않고 본인 이름으로 올립니다"]) assert.ok(other.includes(t), `${t}\n${other}`);
  const again = { ...bank, entries: [{ id: "e", at: 1, by: "a", month: "2027-01", text: "문항 천 개를 더 넣었다" }] } as PerfItem;
  assert.match((await told([], [{ no: 12, date: "2027-01-04", text: "문항 천 개를 더 넣었다" }], { items: [again] })).text, /같은 글을 이미 덧붙였습니다/);
});
test("이레 지난 내 원고는 치우고 남의 것은 두며, 한 번에 스무 건까지만 받는다", async () => {
  const s = setup();
  const old = { at: Date.now() - 8 * 86_400_000, lines: "[]" };
  s.data[NEANDER_COL.perfDrafts] = { mine: { who: "a", ...old }, other: { who: "b", ...old }, fresh: { who: "a", at: Date.now(), lines: "[]" } };
  await makeDraft(s.w, [item()], []);
  assert.deepEqual(Object.keys(s.data[NEANDER_COL.perfDrafts]).filter((id) => ["mine", "other", "fresh"].includes(id)), ["other", "fresh"]);
  await assert.rejects(makeDraft(s.w, Array.from({ length: DRAFT_MAX + 1 }, () => item()), []), /20건까지/);
  await assert.rejects(makeDraft(s.w, [], []), /올릴 것이 없습니다/);
});
test("고칠 때 말하지 않은 계약과 묶음은 그대로 두고, 비워 보낸 계약은 뗀다", async () => {
  const { w } = setup();
  const was = { ...held, root: "root-1", rootLabel: "가을 행사" } as PerfItem;
  const base = { ...item({ type: "sales", biz: "exp", group: "가을 행사" }) };
  const keep = await inputOf(w, base, was);
  assert.deepEqual([(keep.money as Doc).projectId, keep.root], ["p1", "root-1"]);
  assert.equal((await inputOf(w, { ...base, contract: "" }, was)).money, undefined);
  assert.equal(((await inputOf(w, { ...base, contract: "PJ-2612-02" }, was)).money as Doc).projectId, "p2");
  assert.equal((await inputOf(w, { ...base, group: "다른 묶음" }, was)).root, undefined, "묶음을 바꾸면 새로 정한다");
  const wrote = { ...was, people: [{ id: "a", did: "설치했다", claim: 40 }, { id: "c", did: "운영했다", claim: 60 }] } as PerfItem;
  const moved = (await inputOf(w, { ...base, people: [{ name: "나", share: 30 }, { name: "사아자", did: "운영하고 정산했다", share: 70 }] }, wrote)).people;
  assert.deepEqual(moved, [{ id: "a", did: "설치했다", claim: 30 }, { id: "c", did: "운영하고 정산했다", claim: 70 }], "몫만 고치면 적힌 한 일은 그대로다");
  const edit = TOOLS.find((t) => t.name === "performance_edit")!;
  assert.deepEqual(misfits(edit.inputSchema, { no: 1, print: 1, set: { people: [{ name: "나", share: 100 }] } }), []);
});
test("어느 달의 성과인가 — 확정한 달이면 확정한 다음 날부터는 다음 달에 든다", () => {
  const closed = { ...emptyMonth("2026-12"), status: "closed" as const, closedAt: Date.UTC(2026, 11, 29, 3), closed: { at: Date.UTC(2026, 11, 29, 3) } } as never;
  const w = (p: object = {}) => ({ today: "2027-01-05", months: [], open: ["2027-01", "2026-12"], gate, ...p });
  assert.deepEqual(["2026-12-31", "2027-01-01"].map((d) => monthFor(w(), d, "날")), ["2026-12", "2027-01"]);
  const after = w({ open: ["2027-01"], months: [closed] });
  assert.throws(() => monthFor(after, "2026-12-20", "날"), /12월은 네 사람이 이미 확정해서 2026-12-20에 한 일을 더 올릴 수 없습니다. 1월에 이어서/);
  assert.throws(() => monthFor(w(), "2026-02-30", "날"), /2026-12-31처럼/);
  assert.throws(() => monthFor(w(), "2027-01-06", "날"), /아직 오지 않은 날/);
});
test("이름과 번호로 찾는다 — 본인은 「나」, 성을 뺀 이름과 님도 알아듣는다", () => {
  const { w } = setup();
  assert.deepEqual(["나", "저", "가나다", "나다", "라마바 님", "사아자씨"].map((n) => personOf(w, n)), ["a", "a", "a", "a", "b", "c"]);
  assert.equal(findItem(w, 12).id, "bank");
  assert.throws(() => findItem(w, 1000), /1000번이 없습니다/);
  assert.deepEqual(itemsIn(w, "2026-12").map((i) => i.id), ["bank", "held"], "뺀 것은 목록에 없다");
  assert.equal(lastDay({ ...w, items: [] }), "2026-12-01", "아직 올린 것이 없으면 먼저 볼 달의 첫날부터 찾는다");
  assert.equal(lastDay({ ...w, items: [{ ...bank, createdAt: Date.UTC(2026, 11, 30, 16) }] }), "2026-12-31", "한국 날짜로 센다");
});
test("안내와 도구 설명은 클로드 코드가 자르지 않는 길이이고, 적는 법의 보기가 도구의 칸과 맞는다", () => {
  assert.ok(INTRO.length < 2000, `안내 ${INTRO.length}자`);
  for (const t of TOOLS) assert.ok(t.description.length < 1000 && /^performance_[a-z]+$/.test(t.name), t.name);
  assert.equal(JSON.stringify(TOOLS).length < 24_000, true, `도구 목록 ${JSON.stringify(TOOLS).length}자`);
  const draft = TOOLS.find((t) => t.name === "performance_draft")!;
  assert.deepEqual(misfits(draft.inputSchema, { items: [item({ group: "묶음", money: { amount: 1, note: "견적" }, baseline: "전부터", qty: [{ label: "개", after: 1 }], other: { share: 0 }, helps: [{ to: 1, how: "도왔다" }] })], adds: [{ no: 1, date: "2026-12-31", text: "더했다", people: ["나"], qty_after: 3, evidence: { label: "주소" } }] }), []);
  for (const p of PROMPTS) assert.ok(promptText(p.name, {}).includes("ERP 성과 관리"), p.name);
  assert.match(promptText("upload", { period: "오늘" }), /^내가 오늘 회사에서/);
});
