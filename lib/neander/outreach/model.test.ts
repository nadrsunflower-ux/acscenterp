// 시즌 영업 — 발송 판정 · 복사 · 2차 연락 (가상 이름만 쓴다)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adFooter, applyStatus, campaignStats, campaignsDue, consentTodos, copyToNextYear, findSameName, followUps, hasAdMark, judge, maskEmail,
  mergeTarget, nearSends, parseTargets, parseWon, planMonths, postLink, sanitizeCampaignPatch, sanitizeConsent, sanitizeTarget, tokensIn, tradeOf, tradeStateOf,
  tradeUntil, withAdMark, type Campaign, type ConsentEvent, type SendRecord, type TradeProject,
} from "./model";
import { pickResearch, researchFromTable, sanitizeResearch, type ResearchDoc } from "./research";

const today = "2027-03-10";
const A = "hong@virtual.example";
let seq = 0;
const ev = (kind: ConsentEvent["kind"], date: string, more: Partial<ConsentEvent> = {}): ConsentEvent => ({ id: `e${++seq}`, address: A, kind, date, at: seq, ...more });
const proj = (more: Partial<TradeProject> = {}): TradeProject => ({ id: "p1", code: "T-1", name: "가상 행사", status: "done", endDate: "2027-01-20", paid: true, priced: true, ...more });
const consent = (date = "2026-12-01") => ev("consent", date, { via: "명함", evidence: "사진" });
const run = (events: ConsentEvent[], projects: TradeProject[], campaignId?: string, day = today) => judge({ events, trade: tradeStateOf(projects, day), today: day, campaignId });

const camp = (more: Partial<Campaign> = {}): Campaign => ({ id: "2027-04", code: "2027-04", year: 2027, no: 4, priority: "A", status: "planned", season: "가상 시즌", send1: "2027-02-02", send2: "2027-02-23", eventMonths: ["2027-05"], methods: ["post"], createdAt: 1, ...more });
const send = (more: Partial<SendRecord> = {}): SendRecord => ({ id: `s${++seq}`, campaignId: "2027-04", targetId: "t1", step: 1, method: "post", status: "sent", sentDate: "2027-02-02", createdAt: 1, ...more });

test("판정 1 — 수신거부는 동의 · 거래보다 먼저다. 나중에 동의해도 풀리지 않는다", () => {
  const check = ev("trade-check", "2027-03-01", { campaignId: "c", projectId: "p1", directContact: true, sameGoods: true });
  const v = run([ev("refuse", "2027-02-01"), consent("2027-02-20"), check], [proj()], "c");
  assert.equal(v.level, "block");
  assert.equal(v.code, "refused");
});

test("판정 2 — 동의가 있으면 진행 중인 거래가 있어도 가능", () => {
  assert.equal(run([consent()], [proj({ status: "active" })]).code, "consent");
  assert.equal(run([consent()], []).level, "allow");
});

test("철회하면 거래가 6개월 안이어도 막는다. 철회 뒤 새로 동의하면 풀린다", () => {
  assert.equal(run([consent("2026-12-01"), ev("withdraw", "2027-01-05")], [proj()]).code, "withdrawn");
  assert.equal(run([ev("withdraw", "2027-01-05"), consent("2027-02-01")], []).level, "allow");
  // 옛 동의를 나중에 적어 넣어도 철회가 이긴다
  assert.equal(run([ev("withdraw", "2027-01-05"), consent("2026-11-01")], []).level, "block");
});

test("판정 3 — 진행 중인 거래가 있으면 끝난 거래가 6개월 안이어도 막는다", () => {
  const v = run([], [proj(), proj({ id: "p2", code: "T-2", status: "ongoing", endDate: undefined })]);
  assert.equal(v.level, "block");
  assert.equal(v.code, "running");
  // 선금을 받은 심사 중 건 · 종료일이 아직 안 온 완료 건도 진행 중이다
  assert.equal(tradeOf(proj({ status: "planning", paid: true }), today).kind, "running");
  assert.equal(tradeOf(proj({ endDate: "2027-03-11" }), today).kind, "running");
});

test("판정 4 — 두 가지를 다 체크한 그 캠페인만 가능", () => {
  assert.equal(run([], [proj()], "c").level, "check");
  const both = ev("trade-check", "2027-03-01", { campaignId: "c", projectId: "p1", directContact: true, sameGoods: true, by: "me@x.example" });
  const ok = run([both], [proj()], "c");
  assert.deepEqual([ok.level, ok.code, ok.checkedBy, ok.checkedDate], ["allow", "trade-ok", "me@x.example", "2027-03-01"]);
  assert.equal(run([both], [proj()], "other").level, "check");
  assert.equal(run([both], [proj({ id: "p9" })], "c").level, "check", "다른 거래의 확인은 쓰지 않는다");
  assert.equal(run([{ ...both, sameGoods: false }], [proj()], "c").level, "check");
  // 체크를 거두면 다시 확인 필요
  assert.equal(run([both, ev("trade-check", "2027-03-02", { campaignId: "c", projectId: "p1", directContact: true, sameGoods: false })], [proj()], "c").level, "check");
  // 기한이 지나면 체크가 있어도 막는다
  assert.equal(run([both], [proj()], "c", "2027-07-21").level, "block");
});

test("종료일 · 입금 기록이 비면 가능으로 치지 않는다", () => {
  const both = ev("trade-check", "2027-03-01", { campaignId: "c", projectId: "p1", directContact: true, sameGoods: true });
  assert.equal(run([both], [proj({ endDate: undefined })], "c").code, "need-end");
  assert.equal(run([both], [proj({ paid: false })], "c").code, "need-paid");
});

test("판정 5 — 문의 · 견적만 있던 곳, 취소, 무상 제공, 6개월 지난 거래는 막는다", () => {
  for (const p of [proj({ status: "planning", paid: false }), proj({ status: "cancelled" }), proj({ paid: false, priced: false }), proj({ endDate: "2026-09-09" })]) {
    const v = run([], [p]);
    assert.deepEqual([v.level, v.code], ["block", "none"]);
  }
  assert.equal(run([], []).level, "block");
});

test("6개월 — 월말 · 마지막 날까지 가능", () => {
  assert.equal(tradeUntil("2026-10-31"), "2027-04-30");
  assert.equal(tradeUntil("2026-08-31"), "2027-02-28");
  assert.equal(tradeUntil("2027-08-31"), "2028-02-29");
  const p = proj({ endDate: "2026-10-31" });
  assert.equal(tradeOf(p, "2027-04-30").kind, "ended");
  assert.equal(tradeOf(p, "2027-05-01").kind, "expired");
});

test("동의 기록은 날 · 방법 · 증거가 다 있어야 한다", () => {
  assert.equal(sanitizeConsent({ address: A, kind: "consent", date: "2027-03-01", via: "명함" }, today).ok, false);
  assert.equal(sanitizeConsent({ address: A, kind: "consent", date: "2027-03-11", via: "명함", evidence: "사진" }, today).ok, false);
  const ok = sanitizeConsent({ address: " Hong@Virtual.example ", kind: "consent", date: "2027-03-01", via: "명함", evidence: "사진" }, today);
  assert.equal(ok.ok && ok.value.address, A);
});

test("동의 2년 재확인 · 처리 결과 알림 14일", () => {
  const old = consent("2025-04-20");
  const todo = consentTodos([old, ev("notice", "2025-04-21", { refId: old.id })], today);
  assert.deepEqual(todo.map((t) => [t.kind, t.due]), [["renew", "2027-04-20"]]);
  const r = ev("refuse", "2027-03-05");
  assert.deepEqual(consentTodos([r], today).map((t) => [t.kind, t.due]), [["notice", "2027-03-19"]]);
  assert.equal(consentTodos([r, ev("notice", "2027-03-06", { refId: r.id })], today).length, 0);
});

test("다음 해로 복사 — 52주 뒤(요일 유지) · 행사 달 1년 뒤 · 작년 자료 표시", () => {
  const c = copyToNextYear(camp({ send1: "2027-11-02", send2: "2027-11-23", eventMonths: ["2027-12", "2028-01"], evidence: "검색 지수 10", status: "done", topics: ["가상"] }), 9);
  assert.deepEqual([c.id, c.year, c.send1, c.send2, c.status, c.copiedFrom], ["2028-04", 2028, "2028-10-31", "2028-11-21", "planned", "2027-04"]);
  assert.equal(new Date("2027-11-02").getUTCDay(), new Date(c.send1!).getUTCDay());
  assert.deepEqual(c.eventMonths, ["2028-12", "2029-01"]);
  assert.equal(c.evidence, "[작년 자료] 검색 지수 10");
  assert.equal(copyToNextYear(c, 9).evidence, "[작년 자료] 검색 지수 10", "두 번 붙지 않는다");
});

test("연간 표 — 다음 해 6월까지. 전년도 12월에 보내면 그 달부터", () => {
  const m = planMonths(2027, [camp()]);
  assert.deepEqual([m[0], m[m.length - 1], m.length], ["2027-01", "2028-06", 18]);
  assert.equal(planMonths(2033, [camp({ send1: "2032-12-28", send2: undefined })])[0], "2032-12");
  assert.equal(sanitizeCampaignPatch({ eventMonths: ["2028-13"] }).ok, false);
});

test("2차 연락 — 1차를 보냈고 답이 없는 곳만", () => {
  const c = camp();
  const list = (s: SendRecord[], o = {}, day = "2027-02-20") => followUps([c], s, day, o).map((f) => f.date);
  const first = send();
  assert.deepEqual(list([first]), ["2027-02-23"]);
  assert.deepEqual(list([send({ status: "planned", sentDate: undefined })]), []);
  for (const status of ["reply", "quote", "won", "rejected", "refused"] as const) assert.deepEqual(list([send({ status })]), [], status);
  assert.deepEqual(list([first, send({ step: 2, sentDate: "2027-02-20" })]), [], "2차까지 보냈으면 끝");
  assert.deepEqual(list([first, send({ step: 2, status: "planned", sentDate: undefined })]), ["2027-02-23"]);
  assert.deepEqual(list([first], { answered: new Set([first.id]) }), []);
  assert.deepEqual(list([first], { stopped: new Set(["t:t1"]) }), []);
  // 1차를 2차 날짜 뒤에 보냈으면 14일 뒤
  assert.deepEqual(list([send({ sentDate: "2027-03-01" })], {}, "2027-03-10"), ["2027-03-15"]);
  // 발주처로 옮긴 뒤 만든 2차도 같은 곳으로 본다
  assert.deepEqual(list([send({ clientId: "k" }), send({ targetId: undefined, clientId: "k", step: 2 })]), []);
});

test("보낼 캠페인 — 14일 안 · 지남 · 다 보냄", () => {
  const due = (c: Campaign, s: SendRecord[], day: string) => campaignsDue([c], s, day).map((d) => [d.late, d.waiting]);
  assert.deepEqual(due(camp(), [], "2027-01-19"), [[false, 0]]);
  assert.deepEqual(due(camp(), [], "2027-01-18"), []);
  assert.deepEqual(due(camp(), [send({ status: "planned", sentDate: undefined })], "2027-02-10"), [[true, 1]]);
  assert.deepEqual(due(camp(), [send()], "2027-02-10"), []);
  assert.deepEqual(due(camp({ status: "skipped" }), [], "2027-02-10"), []);
});

test("30일 안에 다른 캠페인을 또 보내면 알린다", () => {
  const a = camp();
  const b = camp({ id: "2027-05", code: "2027-05", send1: "2027-02-16" });
  const m = new Map([[a.id, a], [b.id, b]]);
  assert.equal(nearSends("t:t1", b.send1, b.id, [send()], m)[0].days, 14);
  assert.equal(nearSends("t:t1", "2027-03-05", b.id, [send()], m).length, 0);
  assert.equal(nearSends("t:t1", a.send2, a.id, [send()], m).length, 0, "같은 캠페인의 2차는 계획된 것");
});

test("메일은 확인되기 전에 보냄이 되지 않는다", () => {
  const s = send({ method: "mail", status: "planned", sentDate: undefined });
  assert.equal(applyStatus(s, "sent", { today }).ok, false);
  assert.equal(applyStatus(s, "reply", { today }).ok, false);
  const r = applyStatus(s, "sent", { today, date: "2027-03-01", confirmed: true });
  assert.equal(r.ok && r.value.sentDate, "2027-03-01");
  assert.equal(applyStatus(send(), "sent", { today, date: "2027-03-11" }).ok, false);
});

test("성과 — 곳 단위 · 10곳 미만은 비율 없음", () => {
  const won = applyStatus(send(), "won", { today });
  assert.ok(won.ok);
  const st = campaignStats([won.value, send({ targetId: "t1", step: 2 }), send({ targetId: "t2" }), send({ targetId: "t3", status: "planned", sentDate: undefined })]);
  assert.deepEqual([st.sent, st.reply, st.quote, st.won, st.planned, st.showRate], [2, 1, 1, 1, 1, false]);
  // 잘못 눌러 되돌리면 견적 · 수주도 빠진다
  const back = applyStatus(won.value, "reply", { today });
  assert.ok(back.ok && back.value.repliedDate && !back.value.quotedDate && !back.value.wonDate);
  assert.equal(campaignStats(Array.from({ length: 10 }, (_, i) => send({ targetId: `x${i}` }))).showRate, true);
});

test("표 붙여 넣기 — 머리글 차례 · 따옴표 속 줄바꿈 · 금액", () => {
  const rows = parseTargets('금액\t회사명\t맡은 행사\t시기\t출처\n1억 2,000만\t㈜가상기획\t"가상 잔치\n개막식"\t10월\thttps://a.example\n협의\t나라기획\t봄 행사\t4월\t');
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].input.name, rows[0].input.jobs[0].budgetWon, rows[0].input.jobs[0].event], ["㈜가상기획", 120_000_000, "가상 잔치\n개막식"]);
  assert.equal(rows[1].badBudget, "협의");
  assert.equal(parseTargets("가상행사기획\t봄 축제\t4월\t5000만\t메모")[0].input.name, "가상행사기획", "머리글이 없으면 첫 줄도 후보");
  assert.deepEqual(["3.6억원", "136,363,636", "5천만원", ""].map(parseWon), [360_000_000, 136_363_636, 50_000_000, undefined]);
  assert.equal(findSameName("주식회사 가상 기획", [{ name: "㈜가상기획" }])?.name, "㈜가상기획");
});

test("합치기 — 사람이 적은 값은 두고 빈칸과 새 행사만", () => {
  const a = sanitizeTarget({ name: "가상", phone: "02-1", jobs: [{ event: "봄" }] });
  const b = sanitizeTarget({ name: "㈜가상", phone: "02-2", address: "서울", jobs: [{ event: "봄" }, { event: "가을" }] });
  assert.ok(a.ok && b.ok);
  const m = mergeTarget(a.value, b.value);
  assert.deepEqual([m.name, m.phone, m.address, m.jobs.length], ["가상", "02-1", "서울", 2]);
});

test("광고 표시 · 수신거부 링크 · 우편 링크", () => {
  assert.equal(withAdMark("(광고) 안녕"), "(광고) 안녕");
  assert.equal(withAdMark("안녕"), "(광고) 안녕");
  for (const s of ["안녕 (광고)", "[광고] 안녕", "(광 고) 안녕", ""]) assert.equal(hasAdMark(s), false, s);
  const token = "a".repeat(36);
  const f = adFooter({ name: "가상사", email: "a@b.example", phone: "02", address: "서울" }, `https://erp.example/neander/unsubscribe/${token}`);
  assert.deepEqual([tokensIn(f.html), tokensIn(f.text)], [[token], [token]]);
  assert.match(f.text, /수신거부[\s\S]*unsubscribe/i);
  assert.equal(maskEmail(A).includes("hong"), false);
  assert.equal(postLink("https://neander.co.kr/services", "2027-02"), "https://neander.co.kr/services?utm_source=dm&utm_medium=post&utm_campaign=2027-02");
});

test("조사 자료 — null 은 0 이 아니다 · 새 자료가 옛 자료를 덮지 않는다", () => {
  const r = researchFromTable("season", "주제\t1월\n가상 주제\t10\t\t0\t4\t5\t6\t7\t8\t9\t10\t11\t없음\t-12%");
  assert.ok(r.ok);
  const row = (r.value as { rows: { index: (number | null)[]; yoyPct: number }[] }).rows[0];
  assert.deepEqual([row.index[1], row.index[2], row.index[11], row.yoyPct], [null, 0, null, -12]);
  assert.equal(sanitizeResearch("season", { rows: [{ topic: "가상", index: [1, 2] }] }).ok, false);
  const doc = (year: number, surveyedAt: string) => ({ id: `${year}${surveyedAt}`, kind: "rules", year, surveyedAt, data: { rows: [] }, createdAt: 1 }) as ResearchDoc;
  assert.equal(pickResearch([doc(2027, "2026-12-30"), doc(2028, "2027-12-30"), doc(2027, "2027-03-01")], "rules", 2027)?.surveyedAt, "2027-03-01");
});
