import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarWeeks, ddayLabel, daysUntil, filterSchedule, mdLabel, peakUse, periodBounds, registeredGroups, shortagesAhead, upcomingGroups, weekBars, type BoardItem } from "./board";
import { equipmentByDay } from "@/lib/neander/finance/equipment";

const it = (id: string, patch: Partial<BoardItem>): BoardItem => ({ id, code: id, name: id, status: "planning", todosLeft: 0, ...patch });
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
