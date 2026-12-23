import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarWeeks, ddayLabel, daysUntil, filterSchedule, mdLabel, peakUse, periodBounds, barSegments, phasedLabel, registeredGroups, setupRange, teardownRange, withTeardown, shortagesAhead, upcomingGroups, weekBars, type BoardItem } from "./board";
import { equipmentByDay } from "@/lib/neander/finance/equipment";

const it = (id: string, patch: Partial<BoardItem>): BoardItem => ({ id, code: id, name: id, status: "planning", ...patch });
const TODAY = "2026-12-05"; // 토요일

test("D-day 와 날짜 글자", () => {
  assert.equal(daysUntil("2026-12-15", TODAY), 10);
  assert.equal(ddayLabel(10), "D-10");
  assert.equal(ddayLabel(0), "오늘");
  assert.equal(ddayLabel(-3), "D+3");
  assert.equal(mdLabel("2026-12-15"), "12/15(화)");
});

test("일정 묶음 — 이번 주 · 다음 주 · 이번 달 남은 날 · 달마다 · 지난 일정 · 날짜 없음", () => {
  const { groups, undated } = upcomingGroups(
    [
      it("today", { startDate: "2026-12-04", endDate: "2026-12-06" }), // 오늘이 기간 안 → 이번 주
      it("twoday", { startDate: "2026-12-10", endDate: "2026-12-11", deliveryDate: "2026-12-10" }),
      it("oneday", { startDate: "2026-12-15", endDate: "2026-12-15" }),
      it("party", { startDate: "2026-12-31", endDate: "2026-12-31" }),
      it("jan", { startDate: "2027-01-21", endDate: "2027-01-21" }),
      it("old", { startDate: "2026-11-12", endDate: "2026-11-12" }),
      it("none", {}),
    ],
    TODAY,
  );
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.map((x) => x.item.id).join(",")]),
    [
      ["week", "today"],
      ["next", "twoday"],
      ["month", "oneday,party"],
      ["m:2027-01", "jan"],
      ["past:2026-11", "old"],
    ],
  );
  assert.equal(groups[0].label, "이번 주 · 12/5(토) ~ 12/5(토)");
  assert.equal(groups[1].label, "다음 주 · 12/6(일) ~ 12/12(토)");
  assert.deepEqual(undated.map((x) => x.id), ["none"]);
});

test("장비 부족은 오늘 이후만 · 가장 많이 쓰는 날", () => {
  const ps = [
    { id: "a", name: "a", status: "active", startDate: "2026-12-14", endDate: "2026-12-16", equipment: { photobooth: 3 } },
    { id: "b", name: "b", status: "active", startDate: "2026-12-15", endDate: "2026-12-15", equipment: { photobooth: 2, kiosk: 2 } },
    { id: "old", name: "old", status: "done", startDate: "2026-11-01", endDate: "2026-11-01", equipment: { photobooth: 4 } },
  ];
  assert.deepEqual(shortagesAhead(ps, TODAY).map((c) => [c.kind, c.from, c.need]), [["photobooth", "2026-12-15", 5]]);
  const peak = peakUse(equipmentByDay(ps), "2026-12-01", "2026-12-31");
  assert.deepEqual(peak.photobooth, { used: 5, date: "2026-12-15" });
  assert.deepEqual(peak.sajuBooth, { used: 0, date: undefined });
});

test("달력 — 일요일 시작 주 · 막대는 주를 넘으면 잘리고 빈 줄에 놓인다", () => {
  const weeks = calendarWeeks("2026-12");
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0][0], "2026-11-29");
  assert.equal(weeks[4][6], "2027-01-02");
  const items = [
    it("long", { deliveryDate: "2026-12-21", startDate: "2026-12-23", endDate: "2027-01-30" }),
    it("one", { startDate: "2026-12-20", endDate: "2026-12-20" }),
    it("a", { startDate: "2026-12-14", endDate: "2026-12-16" }),
    it("b", { startDate: "2026-12-15", endDate: "2026-12-15" }),
  ];
  const w3 = weekBars(weeks[2], items); // 12/13 ~ 12/19
  assert.deepEqual(w3.bars.map((x) => [x.item.id, x.col, x.span, x.lane]), [["a", 1, 3, 0], ["b", 2, 1, 1]]);
  const w4 = weekBars(weeks[3], items); // 12/20 ~ 12/26
  assert.deepEqual(w4.bars.map((x) => [x.item.id, x.col, x.span, x.lane, x.toAfter]), [["one", 0, 1, 0, false], ["long", 1, 6, 0, true]]);
  const w5 = weekBars(weeks[4], items);
  assert.deepEqual(w5.bars.map((x) => [x.item.id, x.fromBefore, x.toAfter]), [["long", true, true]]);
});

test("세팅 날 — 납기가 진행 시작보다 이를 때만, 막대 앞쪽 칸", () => {
  const jecheon = it("jecheon", { deliveryDate: "2026-12-22", startDate: "2026-12-23", endDate: "2027-01-30" });
  assert.deepEqual(setupRange(jecheon), { from: "2026-12-22", to: "2026-12-22" });
  assert.equal(phasedLabel(jecheon), "세팅 12/22(화) · 진행 12/23(수) ~ 1/30(토)");
  // 같은 날 설치 · 시작일이 문의일(납기보다 이름) · 납기 없음 → 세팅 날 없음
  assert.equal(setupRange(it("same", { deliveryDate: "2026-12-25", startDate: "2026-12-25", endDate: "2026-12-27" })), null);
  assert.equal(setupRange(it("inquiry", { deliveryDate: "2026-12-01", startDate: "2026-11-09", endDate: "2026-12-02" })), null);
  assert.equal(setupRange(it("nodeliv", { startDate: "2026-12-25", endDate: "2026-12-27" })), null);
  assert.equal(phasedLabel(it("same", { deliveryDate: "2026-12-25", startDate: "2026-12-25", endDate: "2026-12-27" })), "12/25(금) ~ 12/27(일)");

  const weeks = calendarWeeks("2026-12");
  // 세팅 이틀이 주를 넘는 건 — 토요일 세팅 · 일요일 세팅 · 월요일 시작
  const two = it("two", { deliveryDate: "2026-12-19", startDate: "2026-12-21", endDate: "2026-12-22" });
  const w3 = weekBars(weeks[2], [jecheon, two]); // 12/13 ~ 12/19
  assert.deepEqual(w3.bars.map((x) => [x.item.id, x.span, x.setup]), [["two", 1, 1]]);
  const w4 = weekBars(weeks[3], [jecheon, two]); // 12/20 ~ 12/26
  assert.deepEqual(w4.bars.map((x) => [x.item.id, x.span, x.setup]), [["two", 3, 1], ["jecheon", 5, 1]]);
  const w5 = weekBars(weeks[4], [jecheon]);
  assert.equal(w5.bars[0].setup, 0);
});

test("철수 날 — 팀 일정의 「철수」가 진행 종료일 뒤일 때만, 막대 뒤쪽 칸", () => {
  const base = it("jecheon", { deliveryDate: "2026-12-22", startDate: "2026-12-23", endDate: "2027-01-30" });
  const sch = [
    { projectId: "jecheon", date: "2027-01-31", title: "[PJ-2612-16 제천] 철수" },
    { projectId: "jecheon", date: "2027-01-30", title: "행사 마지막 날" },
    { projectId: "same", date: "2026-12-27", title: "운영 끝나고 철수" }, // 종료일 당일 철수 → 따로 없음
    { projectId: "far", date: "2027-03-01", title: "철수" }, // 너무 멂 → 무시
  ];
  const [jecheon, same, far] = withTeardown(
    [base, it("same", { deliveryDate: "2026-12-25", startDate: "2026-12-25", endDate: "2026-12-27" }), it("far", { startDate: "2027-01-10", endDate: "2027-01-10" })],
    sch,
  );
  assert.equal(jecheon.teardownDate, "2027-01-31");
  assert.equal(same.teardownDate, undefined);
  assert.equal(far.teardownDate, undefined);
  assert.deepEqual(teardownRange(jecheon), { from: "2027-01-31", to: "2027-01-31" });
  assert.equal(phasedLabel(jecheon), "세팅 12/22(화) · 진행 12/23(수) ~ 1/30(토) · 철수 1/31(일)");

  const jan = calendarWeeks("2027-01");
  const last = weekBars(jan.at(-1)!, [jecheon]); // 1/31(일) ~ 2/6
  assert.deepEqual(last.bars.map((x) => [x.span, x.setup, x.teardown, x.fromBefore]), [[1, 0, 1, true]]);
  assert.deepEqual(barSegments(last.bars[0]).map((x) => x.kind), ["teardown"]);
  const prev = weekBars(jan.at(-2)!, [jecheon]); // 1/24 ~ 1/30 — 진행만, 다음 주로 이어짐
  assert.deepEqual(prev.bars.map((x) => [x.span, x.teardown, x.toAfter]), [[7, 0, true]]);
  // 한 주에 세팅 · 진행 · 철수가 다 들어가는 짧은 행사
  const short = withTeardown([it("s", { deliveryDate: "2026-12-14", startDate: "2026-12-15", endDate: "2026-12-16" })], [{ projectId: "s", date: "2026-12-17", title: "철수 · 용달" }])[0];
  const w = weekBars(calendarWeeks("2026-12")[2], [short]).bars[0];
  assert.deepEqual(barSegments(w), [{ kind: "setup", span: 1 }, { kind: "run", span: 2 }, { kind: "teardown", span: 1 }]);
});

test("일정 걸러내기 — 기간은 겹치면 넣고 · 날짜 없는 건은 남기고 · 돈 · 장비", () => {
  const money = (received: number, unpaid: number) => ({ revenue: 1, received, unpaid, profit: 0, margin: null });
  const items = [
    it("past-late", { status: "done", startDate: "2026-11-10", money: money(0, 100) }),
    it("past-paid", { status: "done", startDate: "2026-11-12", money: money(100, 0) }),
    it("span", { status: "active", startDate: "2026-11-28", endDate: "2026-12-02", money: money(50, 50), equipment: { kiosk: 2 } }),
    it("jan", { status: "planning", startDate: "2027-01-09", equipment: { photobooth: 1 } }),
    it("undated", { status: "active", money: money(0, 30) }),
  ];
  const ids = (f: Parameters<typeof filterSchedule>[1]) => filterSchedule(items, f, TODAY, []).map((p) => p.id);
  assert.deepEqual(ids({ period: "ahead", money: "all", equip: "all" }), ["jan", "undated"]);
  assert.deepEqual(ids({ period: "thisMonth", money: "all", equip: "all" }), ["span", "undated"]); // 11/28~12/2 는 12월과 겹침
  assert.deepEqual(ids({ period: "nextMonth", money: "all", equip: "all" }), ["jan", "undated"]);
  assert.deepEqual(ids({ period: "custom", from: "2026-11-11", to: "2026-11-30", money: "all", equip: "all" }), ["past-paid", "span", "undated"]);
  assert.deepEqual(ids({ period: "all", money: "late", equip: "all" }), ["past-late"]);
  assert.deepEqual(ids({ period: "all", money: "toCome", equip: "all" }), ["span", "undated"]);
  assert.deepEqual(ids({ period: "all", money: "paid", equip: "all" }), ["past-paid"]);
  assert.deepEqual(ids({ period: "all", money: "quote", equip: "all" }), ["jan"]);
  assert.deepEqual(ids({ period: "all", money: "all", equip: "any" }), ["span", "jan"]);
  assert.deepEqual(ids({ period: "all", money: "all", equip: "kiosk" }), ["span"]);
  assert.deepEqual(periodBounds({ period: "custom", from: "2027-01-31", to: "2027-01-01" }, TODAY), { from: "2027-01-01", to: "2027-01-31" });
});

test("등록순 — 최근 등록부터 · 등록한 달마다 · 날짜 없는 건도 · 같은 시각은 코드 역순 · 모르면 맨 뒤", () => {
  const at = (iso: string) => Date.parse(iso);
  const groups = registeredGroups([
    it("PJ-2611-01", { code: "PJ-2611-01", createdAt: at("2026-11-03T10:00:00+09:00"), startDate: "2027-01-09" }),
    it("PJ-2612-02", { code: "PJ-2612-02", createdAt: at("2026-12-10T10:00:00+09:00") }),
    it("PJ-2612-09", { code: "PJ-2612-09", createdAt: at("2026-12-01T00:30:00+09:00"), startDate: "2026-12-20" }), // KST 12/1 = UTC 11/30
    it("PJ-2612-10", { code: "PJ-2612-10", createdAt: at("2026-12-01T00:30:00+09:00") }),
    it("old", { code: "PJ-2501-01" }),
  ]);
  assert.deepEqual(groups.map((g) => g.label), ["2026년 12월 등록", "2026년 11월 등록", "등록일 모름"]);
  assert.deepEqual(groups[0].items.map((x) => x.item.id), ["PJ-2612-02", "PJ-2612-10", "PJ-2612-09"]);
  assert.equal(groups[0].items[0].range, null);
  assert.deepEqual(groups[1].items[0].range, { from: "2027-01-09", to: "2027-01-09" });
});
