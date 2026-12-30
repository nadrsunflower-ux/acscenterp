import assert from "node:assert/strict";
import { test } from "node:test";
import { agendaOf, birthdayWork, glWork, ownerIn, type BirthdayEvent } from "./work";
import { toEvent } from "./server/birthday";
import type { Client, State } from "./gl/types";

const TODAY = "2026-12-26";
const ev = (p: Partial<BirthdayEvent>): BirthdayEvent => ({
  id: "x", title: "아티스트", round: "1-1", location: "아이디", start: "2027-01-31", end: "2027-02-01",
  planning: "2026-12-31", design: "2027-01-06", upload: null, notes: "", completed: false, ...p,
});
const states = (e: BirthdayEvent) => Object.fromEntries(birthdayWork([e], TODAY).items.map((i) => [i.label, i.state]));

test("저장된 시각을 한국 날짜로 읽는다", () => {
  const e = toEvent({
    name: "projects/p/databases/(default)/documents/eventTasks/abc",
    fields: { title: { stringValue: " NCT 도영 " }, planningDeadline: { timestampValue: "2026-12-30T15:00:00Z" }, roundMonth: { integerValue: "1" }, roundSession: { integerValue: "1" } },
  });
  assert.deepEqual([e.id, e.title, e.planning, e.round, e.completed], ["abc", "NCT 도영", "2026-12-31", "1-1", false]);
});

test("기획 마감: 남았으면 할 일, 지났으면 기한 지남, 완료면 끝남", () => {
  assert.deepEqual(states(ev({})), { "기획 마감": "todo", "디피&포장": "todo" });
  assert.equal(states(ev({ planning: "2026-12-20" }))["기획 마감"], "late");
  assert.equal(states(ev({ planning: "2026-12-20", completed: true }))["기획 마감"], "done");
});

test("디피&포장은 행사 하루 전 — 여러 날 행사도 첫날 하루 전, 행사 · 디자인 마감 · 업로드는 일정으로 띄우지 않는다", () => {
  const r = birthdayWork([ev({ upload: "2027-01-20" })], TODAY);
  assert.deepEqual(r.items.map((i) => [i.label, i.date]), [["기획 마감", "2026-12-31"], ["디피&포장", "2027-01-30"]]);
  assert.equal(r.items[1].end, undefined);
  const facts = Object.fromEntries(r.items[1].facts);
  assert.equal(facts["디자인 마감"], "1월 6일 (수)");
  assert.equal(states(ev({ start: "2026-12-26", end: "2026-12-27", planning: "2026-12-01" }))["디피&포장"], "done");
  assert.equal(states(ev({ start: "2026-12-27", end: "2026-12-27", planning: "2026-12-01" }))["디피&포장"], "todo");
});

test("행사가 끝났으면 완료 표시가 없어도 기한 지남으로 띄우지 않는다", () => {
  assert.equal(states(ev({ planning: "2026-09-30", design: null, start: "2026-10-26", end: "2026-10-27" }))["기획 마감"], "done");
});

test("행사가 기획 마감보다 빠르면 날짜 미정으로 보고 알린다", () => {
  const r = birthdayWork([ev({ start: "2026-12-25", end: "2026-12-25", planning: "2027-01-13" })], TODAY);
  assert.equal(r.items.some((i) => i.label === "디피&포장"), false);
  assert.equal(r.items.find((i) => i.label === "기획 마감")?.state, "todo");
  assert.equal(r.notices.length, 1);
});

test("선화가 할 예정이면 다혜의 할 일에서 뺀다", () => {
  assert.equal(ownerIn("선화가 할 예정"), "선화");
  assert.equal(ownerIn("서치벤 미리 풀어두기"), undefined);
  assert.deepEqual(states(ev({ notes: "선화가 할 예정" })), { "기획 마감": "info", "디피&포장": "info" });
  assert.equal(states(ev({ notes: "다혜가 할 예정" }))["기획 마감"], "todo");
});

const at = { at: "2026-12-01T00:00:00Z", by: "선화" };
const channel: Client = { id: "a", name: "가", nameEn: "A", kind: "channel", contract: "", quota: 2, note: "", color: "#000", startDate: "2026-11-04", reportDay: 9 };
const delivery: Client = { ...channel, id: "b", name: "나", kind: "delivery", reportDay: null };
const gl = (p: Partial<State>) => glWork({ clients: [channel], posts: [], videos: [], events: [], reports: [], ...p }, TODAY);

test("업로드: 링크 있으면 끝남, 앞날이면 할 일, 지났는데 링크 없으면 기한 지남", () => {
  const post = (id: string, date: string, url?: string) => ({ id, clientId: "a", date, type: "reel" as const, title: id, url, created: at });
  const { items } = gl({ posts: [post("p1", "2026-12-20", "https://x"), post("p2", "2026-12-28"), post("p3", "2026-12-24")] });
  assert.deepEqual(items.filter((i) => i.id.startsWith("g-post")).map((i) => i.state), ["done", "todo", "late"]);
});

test("업로드 상태: 링크 없이 업로드완료로 표시해도 끝남, 제작완료는 아직 할 일", () => {
  const post = (id: string, date: string, status: "made" | "uploaded") => ({ id, clientId: "a", date, type: "reel" as const, title: id, status, created: at });
  const { items } = gl({ posts: [post("p1", "2026-12-20", "uploaded"), post("p2", "2026-12-28", "made"), post("p3", "2026-12-24", "made")] });
  const posts = items.filter((i) => i.id.startsWith("g-post"));
  assert.deepEqual(posts.map((i) => i.state), ["done", "todo", "late"]);
  assert.deepEqual(posts[1].facts[1], ["상태", "제작완료"]);
});

test("보고서: 보낸 달은 끝남, 다음 송부일은 할 일", () => {
  const { items } = gl({ reports: [{ clientId: "a", due: "2026-12-09", from: "2026-11-04", to: "2026-12-09", files: [], sent: { date: "2026-12-09", by: "선화" } }] });
  const r = items.filter((i) => i.id.startsWith("g-report"));
  assert.deepEqual(r.slice(0, 2).map((i) => [i.date, i.state]), [["2026-12-09", "done"], ["2027-01-09", "todo"]]);
});

test("한 달(10일 ~ 다음 달 9일)이 끝나 갈 때는 다음 달 빈 일정도 알린다", () => {
  const empty = { clients: [channel], posts: [], videos: [], events: [], reports: [] };
  assert.deepEqual(gl({}).notices.map((n) => n.text), ["가 12월 업로드 일정 2편 비어 있음"], "12.26 은 12월(12.10 – 1.9)이 14일 남음");
  assert.deepEqual(glWork(empty, "2027-01-01").notices.map((n) => n.text), ["가 12월 업로드 일정 2편 비어 있음", "가 1월 업로드 일정 2편 비어 있음"]);
  assert.equal(glWork(empty, "2027-01-01").notices[1].href.endsWith("?m=2027-01"), true);
  const r = gl({ posts: [{ id: "p", clientId: "a", date: "2026-12-05", type: "reel", title: "x", created: at, url: "https://instagram.com/p/x" }] });
  assert.equal(r.items[0].href.endsWith("?m=2026-11"), true, "12.5 게시물은 11월(11.4 – 12.9) 달력에서 열림");
  assert.deepEqual(r.items.filter((i) => i.id.startsWith("g-report")).slice(0, 2).map((i) => [i.date, i.title]), [["2026-12-09", "11월 보고서 송부"], ["2027-01-09", "12월 보고서 송부"]]);
});

test("영상 전달: 수정 요청을 받은 영상을 알리고, 앞날 일정은 할 일로 둔다", () => {
  const r = gl({
    clients: [delivery],
    videos: [{ id: "v", clientId: "b", title: "1편", month: "2026-12", created: at }],
    events: [
      { id: "e1", clientId: "b", videoId: "v", date: "2026-12-20", type: "draft", created: at },
      { id: "e2", clientId: "b", videoId: "v", date: "2026-12-24", type: "request", text: "자막", created: at },
      { id: "e3", clientId: "b", videoId: "v", date: "2026-12-29", type: "revision", created: at },
    ],
  });
  assert.deepEqual(r.items.map((i) => [i.label, i.state]), [["나 초본 전달", "done"], ["나 수정 요청", "done"], ["나 수정본 1차", "todo"]]);
  assert.ok(r.notices.some((n) => n.text === "나 ‘1편’ 수정"));
});

test("바비온 시리즈 기록: 시리즈 이름이 제목, 차수는 시리즈마다, 수정할 시리즈를 알린다", () => {
  const e = (id: string, type: "plan" | "draft" | "request" | "revision", date: string, series: string) => ({ id, clientId: "b", type, date, series, created: { at: `2026-12-01T00:00:0${id}Z`, by: "선화" } });
  const r = gl({ clients: [delivery], events: [e("1", "plan", "2026-12-11", "궁중견사"), e("2", "plan", "2026-12-11", "북부대공"), e("3", "request", "2026-12-14", "궁중견사"), e("4", "revision", "2026-12-15", "궁중견사"), e("5", "request", "2026-12-16", "북부대공")] });
  assert.deepEqual(r.items.map((i) => [i.label, i.title]), [["나 기획 전달", "궁중견사 · 북부대공"], ["나 수정 요청", "궁중견사"], ["나 수정본 1차", "궁중견사"], ["나 수정 요청", "북부대공"]]);
  assert.deepEqual(r.notices.map((n) => n.text), ["나 ‘북부대공’ 수정"], "시리즈로 기획을 보낸 달은 기획이 비었다고 알리지 않는다");
});

test("한 달 기준이 30일인 업체(제이진옴므): 12.30 – 1.29 = 1월", () => {
  const jj: Client = { ...channel, monthStart: 30, startDate: "2026-12-28", reportDay: 29 };
  const r = gl({ clients: [jj], posts: [{ id: "p", clientId: "a", date: "2027-01-05", type: "reel", title: "x", created: at }] });
  assert.equal(r.items.find((i) => i.id === "g-post-p")!.href.endsWith("?m=2027-01"), true);
  assert.deepEqual(r.items.filter((i) => i.id.startsWith("g-report")).slice(0, 2).map((i) => [i.date, i.title]), [["2027-01-29", "1월 보고서 송부"], ["2027-02-28", "2월 보고서 송부"]]);
});

test("할 일은 기한 지남 · 이번 주 · 다음 주 · 그 뒤로 나뉜다", () => {
  const { items } = birthdayWork([ev({ id: "1", planning: "2026-12-20" }), ev({ id: "2", planning: "2026-12-27" }), ev({ id: "3", planning: "2026-12-31" })], TODAY);
  const plans = items.filter((i) => i.label === "기획 마감");
  assert.deepEqual(agendaOf(plans, TODAY, "2026-12-27").map((g) => [g.title, g.items.length]), [["기한 지남", 1], ["이번 주", 1], ["다음 주", 1]]);
});

test("바비온: 같은 날 기획 전달은 한 줄, 업체 업로드는 체크 전 · 후로 상태가 다르다", () => {
  const v = (id: string, upload: string, uploaded?: { date: string; by: string }) => ({ id, clientId: "b", title: id, month: "2026-12", upload, uploaded, created: at });
  const plan = (videoId: string) => ({ id: `p${videoId}`, clientId: "b", date: "2026-12-08", type: "plan" as const, videoId, created: at });
  const r = gl({
    clients: [delivery],
    videos: [v("가", "2026-12-24", { date: "2026-12-24", by: "선화" }), v("나", "2026-12-25"), v("다", "2026-12-26"), v("라", "2026-12-29")],
    events: ["가", "나", "다", "라"].map(plan),
  });
  const plans = r.items.filter((i) => i.label === "나 기획 전달");
  assert.deepEqual(plans.map((i) => [i.title, i.date]), [["4편", "2026-12-08"]]);
  assert.deepEqual(
    r.items.filter((i) => i.label === "나 업체 업로드").map((i) => [i.title, i.state]),
    [["가", "done"], ["나", "late"], ["다", "todo"], ["라", "info"]],
  );
});
