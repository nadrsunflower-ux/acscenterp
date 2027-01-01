// ============================================================
//  클로드 코드로 올리고 고치고 답하는 일의 시험 — 두 번 올라가지 않는가 · 본 그대로, 본 달에 남는가 · 말한 것과 저장된 것이 같은가
//  npm run performance:test     (저장소는 흉내 낸 것이고, 오늘은 2027-01-05 로 둔다)
// ============================================================
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { NEANDER_COL as C } from "@/lib/neander/collections";
import { AccessError } from "@/lib/neander/server/auth";
import { bodyPrint, itemAt } from "../../content";
import type { PerfItem, PerfLink } from "../../model";
import { make } from "../../testkit";
import { actionsOf } from "../actions";
import { asItem, forgetGate, requirePc, requireUploader, sha256, type Gate } from "../store";
import { storeOf, type Data, type Row } from "../teststore";
import { uploadDraft, type SentItem } from "./draft";
import { RUN, monthSeen, type ToolName } from "./run";
import { isTold } from "./tools";
import { worldOf, type World } from "./world";

const NOW = Date.UTC(2027, 0, 5, 3);
mock.timers.enable({ apis: ["Date"], now: NOW });
const [DEC, JAN] = ["2026-12", "2027-01"];
const EXECS = [["a", "가나다"], ["b", "라마바"], ["c", "사아자"], ["d", "차카타"]].map(([id, name]) => ({ id, name, color: "" }));
const gateOf = (n: number): Gate => ({ me: { ...EXECS[n], email: "", via: "cc" }, execs: EXECS, settings: { execs: EXECS.map((e) => e.id), startMonth: DEC } });
const [GA, LA, SA] = [0, 1, 2];

function space(items: PerfItem[] = []) {
  forgetGate();
  const data: Data = {
    [C.perfItems]: Object.fromEntries(items.map(({ id, ...i }) => [id, JSON.parse(JSON.stringify(i)) as Row])),
    [C.perfMeta]: { head: { no: 20 }, settings: { ...gateOf(GA).settings, names: Object.fromEntries(EXECS.map((e) => [e.id, e.name])) }, pcs: {} },
    [C.finProjects]: { p1: { code: "PJ-2612-01", name: "가을 행사", status: "active" } },
  };
  const db = storeOf(data);
  const world = (n = GA) => worldOf(db, gateOf(n), "https://erp.example");
  const rows = <T>(c: string) => Object.entries(data[c] ?? {}).map(([id, d]) => ({ id, ...d }) as T);
  return {
    data, db, world,
    call: async (name: ToolName, args: object, n = GA) => (RUN[name] as (w: World, a: object, start: number) => Promise<string>)(await world(n), args, Date.now()),
    one: (id: string) => asItem(id, data[C.perfItems][id]),
    byTitle: (t: string) => rows<PerfItem>(C.perfItems).filter((i) => i.title === t),
    ties: () => rows<PerfLink>(C.perfLinks).map((l) => [asItem(l.from, data[C.perfItems][l.from]).title, l.to ? asItem(l.to, data[C.perfItems][l.to]).title : l.toText]),
    log: () => rows<{ kind: string; by: string; month: string; data: { via?: string } }>(C.perfLog),
  };
}
const item = (p: Partial<SentItem> = {}): SentItem => ({
  title: "교육 사이트 첫 화면 새로 만들기", summary: "강의 상품을 한눈에 보이게 첫 화면을 다시 짜서 배포했다", biz: "edu", type: "asset", end: "2026-12-29",
  people: [{ name: "나", did: "화면을 설계하고 만들었다", share: 100 }], evidence: [{ label: "배포 주소", url: "https://edu.example/" }], ...p,
});
const PRICE = { title: "교육 상품 가격표", summary: "상품마다 값을 정리해 표로 만들었다", evidence: [{ label: "가격표 파일" }] };
const CLIP = { title: "문제은행 소개 영상", summary: "문항이 늘어난 과정을 짧은 영상으로 만들었다", evidence: [{ label: "영상 파일" }] };
const bank = () => make({ id: "bank", no: 12, title: "영어 문제은행 문항 만들기", summary: "수능 영어 문항을 만들어 넣었다", root: "문제은행", rootLabel: "문제은행", who: { a: 60, b: 40 }, createdBy: "a", qty: [{ label: "문항", before: 0, after: 160000, unit: "개" }] });
/** 넷을 적은 원고 — 2번은 1번을, 3번은 있는 성과와 아직 없는 결과를 도왔고, 4번은 1월에 덧붙인 것이다 */
async function drafted(s: ReturnType<typeof space>) {
  const text = await s.call("performance_draft", {
    items: [item(), item({ ...PRICE, helps: [{ to_new: 1, how: "가격표를 첫 화면에 그대로 실었다" }] }), item({ ...CLIP, helps: [{ to: 12, how: "영상을 보고 문의가 왔다" }, { to_text: "학원과 맺을 계약", how: "영상을 보고 연락이 왔다" }] })],
    adds: [{ no: 12, date: "2027-01-04", text: "문항 천 개를 더 넣었다", qty_after: 161000 }],
  });
  return /^원고 (\w+) — 4건을 올릴 수 있습니다/.exec(text)?.[1] ?? assert.fail(text);
}
const ALL = [["교육 상품 가격표", "교육 사이트 첫 화면 새로 만들기"], ["문제은행 소개 영상", "영어 문제은행 문항 만들기"], ["문제은행 소개 영상", "학원과 맺을 계약"]];

test("원고의 일부만 올리고 나머지를 이어 올린다 — 몇 번을 불러도 한 번만 올라가고 한 번만 이어진다", async () => {
  const s = space([bank()]);
  const draft = await drafted(s);
  const first = await s.call("performance_upload", { draft, only: [2, 9] });
  for (const t of ["1건을 올렸습니다.\n2. 성과 21 「교육 상품 가격표」 (12월) https://erp.example/", "9번은 이 원고에 없거나", "아직 올리지 않은 줄: 1번 「교육 사이트 첫 화면 새로 만들기」, 3번 「문제은행 소개 영상」, 4번", "2번이 도운 1번은 그 줄을 올리면 저절로 이어집니다."]) assert.ok(first.includes(t), `${t}\n${first}`);
  assert.deepEqual([s.ties(), s.one("bank").entries.length], [[], 0]);

  const rest = await s.call("performance_upload", { draft });
  for (const t of ["3건을 올렸습니다.\n1. 성과 22 ", "4. 성과 12 「영어 문제은행 문항 만들기」에 덧붙임 (1월)", "앞서 올린 것\n2. 성과 21 "]) assert.ok(rest.includes(t), `${t}\n${rest}`);
  for (const t of ["올리지 않은 줄", "저절로 이어집니다", "잇지 못한 것"]) assert.ok(!rest.includes(t), `${t}\n${rest}`);
  const done = () => {
    assert.deepEqual(s.ties().sort(), [...ALL].sort());
    assert.deepEqual([...[item(), PRICE, CLIP].map((x) => s.byTitle(x.title!).length), s.one("bank").entries.length, s.one("bank").qty[0].after], [1, 1, 1, 1, 161000]);
  };
  done();
  assert.ok((await s.call("performance_upload", { draft })).startsWith("이 원고는 이미 모두 올렸습니다.\n\n앞서 올린 것\n1. "));
  done();
  assert.ok(s.log().length >= 4 && s.log().every((r) => r.by === "a" && r.data.via === "cc"), "클로드 코드로 한 것이라고 기록에 남는다");

  // 저장은 됐는데 원고에 적기 전에 끊긴 것
  Object.assign(s.data[C.perfDrafts][draft], { done: {}, tied: [] });
  assert.ok(!(await s.call("performance_upload", { draft })).includes("잇지 못한 것"));
  done();
});
test("시간이 모자라면 남기고 돌아오고, 남의 원고는 올리지 못한다", async () => {
  const s = space([bank()]);
  const draft = await drafted(s);
  const late = await uploadDraft(await s.world(), draft, undefined, NOW - 1);
  assert.ok(late.startsWith("이번에 올린 것이 없습니다.") && late.includes("4건이 남았습니다 (1, 2, 3, 4번)"), late);
  await assert.rejects(s.call("performance_upload", { draft }, LA), /찾지 못했습니다/);
  assert.equal(s.ties().length + s.log().length, 0);
});
test("검사한 뒤 그 사이에 남이 먼저 올린 계약이면 그 줄만 까닭을 붙여 남기고, 그것을 도운 줄은 어떻게 이을지 말한다", async () => {
  const s = space();
  const deal = { title: "가을 행사 계약", summary: "가을 행사를 제안해 계약했다", biz: "exp", type: "sales", contract: "PJ-2612-01" };
  const draft = /^원고 (\w+)/.exec(await s.call("performance_draft", { items: [item(deal), item({ ...PRICE, helps: [{ to_new: 1, how: "가격표로 견적을 냈다" }] })] }))![1];
  const theirs = /^원고 (\w+)/.exec(await s.call("performance_draft", { items: [item({ ...deal, title: "포토부스 두 대 납품", summary: "이틀 동안 기계를 나르고 운영했다" })] }, LA))![1];
  await s.call("performance_upload", { draft: theirs }, LA);
  const text = await s.call("performance_upload", { draft });
  assert.match(text, /1건을 올렸습니다\.[\s\S]*올리지 못한 것\n1\. 「가을 행사 계약」: 이 계약은 이미 성과 21 「포토부스 두 대 납품」에 있습니다/);
  assert.match(text, /2번이 도운 1번은 올리지 못했습니다\. 다시 올린 뒤 performance_link 로 이어 주세요\./);
  assert.ok(!text.includes("저절로 이어집니다"), text);
});
test("덧붙이기 전에 알린 몫이 올린 뒤의 몫과 같다", async () => {
  const cases: [who: number, date: string, people: string[] | undefined, want: string][] = [
    [GA, "2026-12-30", undefined, "지금 적힌 대로 둡니다: 가나다 60% · 라마바 40%"], [GA, "2027-01-04", undefined, "새로 나눕니다: 가나다 100% · 라마바 0%"], [GA, "2027-01-04", ["나", "라마바", "사아자"], "새로 나눕니다: 가나다 34% · 라마바 33% · 사아자 33%"],
    [SA, "2026-12-30", undefined, "지금 적힌 대로 둡니다: 가나다 60% · 라마바 40% · 사아자 0%"], [SA, "2027-01-04", ["가나다"], "새로 나눕니다: 가나다 0% · 라마바 0% · 사아자 100%"],
  ];
  for (const [n, date, people, want] of cases) {
    const s = space([bank()]);
    const text = await s.call("performance_draft", { adds: [{ no: 12, date, text: "해설을 붙였다", ...(people ? { people } : {}) }] }, n);
    assert.ok(text.includes(want), `${want}\n${text}`);
    assert.equal(text.includes("이름이 없는 성과입니다"), n === SA);
    await s.call("performance_upload", { draft: /^원고 (\w+)/.exec(text)![1] }, n);
    const now = itemAt(s.one("bank"), date.slice(0, 7)).people.map((p) => `${EXECS.find((e) => e.id === p.id)!.name} ${p.claim}%`).join(" · ");
    assert.ok(text.includes(`: ${now}.`), `${now}\n${text}`);
  }
});
test("12월 내용을 보고 맞다고 한 것은, 달을 말하지 않아도 12월에 남는다", async () => {
  const s = space([bank()]);
  const confirmed = (month: string, who: string) => !!itemAt(s.one("bank"), month).confirms[who];
  const was = bodyPrint(itemAt(s.one("bank"), DEC));
  await actionsOf(s.db, gateOf(LA))["item.append"]({ id: "bank", month: JAN, text: "1월에 문항을 더 넣었다", qtyAfter: 161000 });
  const text = await s.call("performance_reply", { replies: [{ no: 12, kind: "confirm", print: was }] });
  assert.match(text, /성과 12: 12월의 내용과 몫이 맞다고 확인했습니다\./);
  assert.deepEqual([confirmed(DEC, "a"), confirmed(JAN, "a")], [true, false]);
  assert.match(await s.call("performance_reply", { replies: [{ no: 12, kind: "confirm", print: bodyPrint(itemAt(s.one("bank"), JAN)) }] }), /1월의 내용과 몫이/);
  assert.match(await s.call("performance_reply", { replies: [{ no: 12, kind: "confirm", print: 1 }] }), /하지 못했습니다/, "본 적 없는 내용은 확인하지 않는다");
});
test("두 달의 내용이 같으면 아직 답하지 않은 달부터 답한 것으로 본다", async () => {
  const s = space([make({ id: "solo", no: 12, title: "가을 행사 준비", who: { a: 100 }, createdBy: "b", source: "survey" })]);
  await actionsOf(s.db, gateOf(GA))["item.append"]({ id: "solo", month: JAN, text: "1월에도 이어서 준비했다" });
  const [d, j] = [DEC, JAN].map((m) => itemAt(s.one("solo"), m));
  assert.deepEqual([bodyPrint(d) === bodyPrint(j), d.confirms, Object.keys(j.confirms)], [true, {}, ["a"]], "1월에 덧붙인 본인은 1월 것만 확인했다");
  assert.match(await s.call("performance_reply", { replies: [{ no: 12, kind: "confirm", print: bodyPrint(d) }] }), /12월의 내용과 몫이/);
  const seen = async () => s.call("performance_reply", { replies: [{ no: 12, kind: "seen", print: bodyPrint(d) }] }, SA);
  assert.match(await seen(), /12월의 내용과 근거를 보았다고/);
  assert.match(await seen(), /1월의 내용과 근거를 보았다고/, "12월에 답했으면 다음은 1월이다");
  const w = await s.world();
  assert.deepEqual([monthSeen(w, s.one("solo"), {}), monthSeen(w, s.one("solo"), { month: DEC, print: 1 }), monthSeen(w, s.one("solo"), { print: 1 })], [JAN, DEC, JAN], "말한 달이 먼저이고, 맞는 달이 없으면 마지막으로 적은 달");
});
test("고칠 때 other 와 money 는 보낸 칸만 바뀌고, 고친 본인이 확인한 것으로 남았다고 알린다", async () => {
  const fair = make({ id: "fair", no: 12, title: "가을 행사 운영", summary: "이틀 동안 운영했다", biz: "exp", type: "sales", who: { a: 50, b: 30 }, other: 20, otherWho: "촬영 업체가 시연 촬영", money: { amount: 3_000_000, note: "견적서" }, createdBy: "a", confirms: { b: 1 } });
  const s = space([fair]);
  const now = () => s.one("fair");
  // 근거만 더하면 다른 사람의 확인이 남고, 고친 사람이 확인한 것도 아니다
  const proof = await s.call("performance_edit", { no: 12, print: bodyPrint(now()), add_evidence: [{ label: "현장 사진" }] });
  assert.ok(!/확인이 지워졌습니다|확인한 것으로/.test(proof), proof);
  assert.deepEqual([now().confirms, now().evidence.map((e) => [e.label, e.by])], [{ b: 1 }, [["현장 사진", "a"]]]);

  const text = await s.call("performance_edit", { no: 12, print: bodyPrint(now()), set: { other: { share: 10 }, money: { amount: 3_500_000 }, people: [{ name: "나", share: 60 }, { name: "라마바", share: 30 }] } });
  assert.deepEqual([now().other, now().otherWho, now().money, now().people.map((p) => [p.claim, p.did])], [10, "촬영 업체가 시연 촬영", { amount: 3_500_000, note: "견적서" }, [[60, "만들었다"], [30, "만들었다"]]]);
  assert.deepEqual(now().confirms, { a: NOW });
  assert.match(text, /라마바 님의 확인이 지워졌습니다[\s\S]*가나다 님이 확인한 것으로 함께 기록됐습니다[\s\S]*unconfirm/);
  await s.call("performance_reply", { replies: [{ no: 12, kind: "unconfirm" }] });
  assert.deepEqual(now().confirms, {});
  await assert.rejects(s.call("performance_edit", { no: 12, print: 1, set: { title: "다른 이름" } }), /print 가 지금 내용과 다릅니다/);
  await assert.rejects(s.call("performance_edit", { no: 12, print: bodyPrint(now()), set: { title: "남의 것 고치기" } }, SA), /함께 한 사람이나 등록한 사람만/);
});
test("저장되지 않는 글은 저장된 척하지 않는다 — 물음에 답한 글은 표시도 남기지 않고 어디에 적을지 말한다", async () => {
  const s = space([{ ...bank(), ask: "해설은 누가 붙였나요?" }]);
  const answer = (more: object) => s.call("performance_reply", { replies: [{ no: 12, kind: "answer", ...more }] });
  assert.match(await answer({ text: "제가 붙였습니다" }), /하지 못했습니다\. 답한 글은 여기에 저장되지 않아 표시도 남기지 않았습니다.*performance_edit/);
  assert.equal(s.one("bank").answered, undefined);
  assert.match(await answer({}), /물음을 확인했다고 남겼습니다\.$/);
  assert.deepEqual(s.one("bank").answered, { a: NOW });
  assert.match(await s.call("performance_reply", { replies: [{ no: 12, kind: "confirm", print: bodyPrint(s.one("bank")), text: "맞습니다" }] }), /맞다고 확인했습니다\. 함께 보낸 글\(text\)은 저장되지 않았습니다\.$/);
});
test("방금 더한 심사기의 열쇠는, 기억해 둔 명단과 맞지 않아도 다시 읽어 받는다", async () => {
  const s = space();
  s.data[C.perfMeta].pcs = { p1: { who: "a", label: "내 PC", up: sha256("up-secret"), made: 1 } };
  const judge = () => requirePc({ headers: new Headers({ "x-neander-judge": "p1.judge-secret" }) }, s.db);
  await assert.rejects(judge(), /연결해 둔 PC가 아닙니다/);
  Object.assign(s.data[C.perfMeta].pcs.p1 as Row, { hash: sha256("judge-secret") });
  mock.timers.setTime(NOW + 6_000);
  try {
    assert.equal((await judge()).pc.id, "p1");
    await assert.rejects(requirePc({ headers: new Headers({ "x-neander-judge": "p1.up-secret" }) }, s.db), /연결해 둔 PC가 아닙니다/, "올리는 열쇠로는 심사에 답할 수 없다");
  } finally {
    mock.timers.setTime(NOW);
  }
});
test("설치 명령이 열쇠만 확인한 것은 「썼다」고 적지 않고, 진짜로 부르면 적는다", async () => {
  const s = space();
  s.data[C.perfMeta].pcs = { p2: { who: "b", label: "내 PC", up: sha256("up-secret-2"), made: 1 } };
  const come = (more: Record<string, string> = {}, key = "p2.up-secret-2") => requireUploader({ headers: new Headers({ authorization: `Bearer ${key}`, ...more }) }, s.db);
  assert.deepEqual((await come({ "x-neander-check": "1" })).me, { id: "b", name: "라마바", email: "", via: "cc" });
  assert.equal(s.data[C.perfMeta].live, undefined);
  await come();
  assert.deepEqual(s.data[C.perfMeta].live, { used: { p2: NOW } });
  for (const key of ["p2.", "p2", "p1.up-secret-2", "p2.up-secret-3"]) await assert.rejects(come({}, key), (e) => e instanceof AccessError && e.status === 401 && e.message.includes("「다시 연결」"), key);
});
test("우리가 적은 까닭만 사람에게 보이고, 장부나 코드가 낸 오류는 보이지 않는다", () => {
  assert.deepEqual([new Error("몫을 더해 100이 되게 적어 주세요."), new AccessError(403, "함께 한 사람만 고칠 수 있습니다.")].map(isTold), [true, true]);
  assert.deepEqual([Object.assign(new Error("5 NOT_FOUND: 문서가 없음"), { code: 5 }), new TypeError("읽을 수 없는 값"), new Error("socket hang up"), "글", undefined].map(isTold), [false, false, false, false, false]);
});
