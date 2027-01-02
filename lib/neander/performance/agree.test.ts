// 심사 셋을 견주는 표의 시험 — npm run performance:test
import assert from "node:assert/strict";
import { test } from "node:test";
import { agreement } from "./agree";
import { M, make, run } from "./testkit";

const judged = (id: string, solo: Record<string, number>, rounds = 1) => {
  const i = make({ id });
  i.months[M] = { ...i.months[M], rounds, verdict: { ...i.months[M].verdict, solo } };
  return i;
};

test("심사 셋의 차이: 심사마다 더 짜게 · 같음 · 더 후하게를 더하면 성과 수이고, 점수 차이가 큰 것부터 선다", () => {
  const items = [judged("x", { j1: 1, j2: 1, j3: 1 }), judged("y", { j1: 1, j2: 2, j3: 4 }, 2), judged("z", { j1: 0.5, j2: 0.4, j3: 0.4 }), judged("w", { j1: 3, j2: 3 })];
  const a = agreement([...items, { ...judged("out", { j1: 1, j2: 9, j3: 9 }), void: { at: 1, by: "a", reason: "" } }], run(items), ["j1", "j2", "j3"]);
  assert.equal(a.count, 4);
  assert.equal(a.close, 3, "네 배로 갈린 하나만 빠진다");
  assert.equal(a.again, 1);
  assert.deepEqual(a.judges, [{ key: "j1", hard: 1, same: 2, kind: 1 }, { key: "j2", hard: 0, same: 4, kind: 0 }, { key: "j3", hard: 0, same: 2, kind: 1 }]);
  assert.deepEqual(a.apart.map((r) => r.id).slice(0, 2), ["y", "z"]);
});

test("심사 셋의 차이: 한 곳만 답한 것은 견주지 않고, 0점으로 본 곳이 있으면 두 배 안으로 치지 않는다", () => {
  const items = [judged("one", { j1: 1 }), judged("zero", { j1: 0, j2: 1, j3: 1 }), judged("none", { j1: 0, j2: 0, j3: 0 })];
  const a = agreement(items, run(items), ["j1", "j2", "j3"]);
  assert.equal(a.count, 2);
  assert.equal(a.close, 1);
  assert.deepEqual(a.judges[0], { key: "j1", hard: 1, same: 1, kind: 0 });
});
