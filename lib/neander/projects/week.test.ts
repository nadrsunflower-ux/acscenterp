import assert from "node:assert/strict";
import { test } from "node:test";
import { hourRange, layoutDay, shortName, slotOf, splitTitle } from "./week";

const s = (title: string, startTime?: string, endTime?: string) => ({ title, startTime, endTime });

test("slot: time strings to minutes, missing end = one hour", () => {
  assert.deepEqual(slotOf({ startTime: "09:30", endTime: "12:00" }), { from: 570, to: 720 });
  assert.deepEqual(slotOf({ startTime: "23:30" }), { from: 1410, to: 1440 });
  assert.equal(slotOf({}), null);
  assert.deepEqual(slotOf({ startTime: "18:00", endTime: "24:00" }), { from: 1080, to: 1440 });
});

test("overlapping slots share the width, separate groups do not", () => {
  const out = layoutDay([s("a", "09:00", "12:00"), s("b", "10:00", "11:00"), s("c", "11:00", "13:00"), s("d", "14:00", "15:00"), s("종일")]);
  const by = Object.fromEntries(out.map((x) => [x.item.title, [x.col, x.cols]]));
  assert.deepEqual(by, { a: [0, 2], b: [1, 2], c: [1, 2], d: [0, 1] });
});

test("names and titles", () => {
  assert.equal(shortName("이동주"), "동주");
  assert.equal(shortName("헬라"), "헬라");
  assert.deepEqual(splitTitle("[PJ-2612-08 주거복지대전] 1차 설치"), { tag: "PJ-2612-08 주거복지대전", rest: "1차 설치" });
  assert.deepEqual(splitTitle("회의"), { rest: "회의" });
  assert.deepEqual(hourRange([s("x", "06:00", "07:00"), s("y", "21:00", "23:30")]), [6, 24]);
  assert.deepEqual(hourRange([]), [8, 22]);
});
