// 「직접 해 보기」 의 모의 계산과, 되풀이해 적은 글을 가리는 자의 시험 — npm run performance:test
import assert from "node:assert/strict";
import { test } from "node:test";
import { alike } from "./model";
import { claimPoints, growPoints, splitPoints } from "./sim";

test("모의 계산: 나눠 올려도 커지지 않고, 이름을 바꿔 나누면 감사가 묶어 되돌린다", () => {
  const one = splitPoints(3_000_000, 1, "same");
  for (const n of [2, 3, 5, 10]) {
    assert.ok(Math.abs(splitPoints(3_000_000, n, "same") - one) < 1e-9);
    assert.ok(splitPoints(3_000_000, n, "renamed") > one * 1.3);
    assert.ok(Math.abs(splitPoints(3_000_000, n, "audited") - one) < 1e-9);
  }
});
test("모의 계산: 16만 개에 1,000개를 더하면 처음 만들 때의 1%도 되지 않고, 여러 번 더해도 합은 같다", () => {
  const all = growPoints(0, 160_000);
  assert.ok(growPoints(160_000, 1_000) < all * 0.01);
  for (const n of [1, 3, 10]) assert.ok(Math.abs(growPoints(160_000, 1_000, n) - growPoints(160_000, 1_000 * n)) < 1e-9);
});
test("모의 계산: 말로만 적은 10억은 장부에 있는 300만 원 계약보다 낮고, 금액을 더 키워도 그대로다", () => {
  assert.ok(claimPoints(1_000_000_000, false) < claimPoints(3_000_000, true));
  assert.equal(claimPoints(1_000_000_000, false), claimPoints(100_000_000, false));
  assert.ok(claimPoints(100_000_000, true) > claimPoints(3_000_000, true) * 5);
});

test("같은 이야기를 말만 바꿔 적은 것과 다른 일을 가른다", () => {
  const a = "문제은행에 16만 문항을 더 넣고 해설을 모두 검수했습니다";
  assert.ok(alike(a, "문제은행에 16만 문항을 더 넣고, 해설을 전부 검수했습니다.") > 0.8);
  assert.ok(alike(a, "겨울 축제 부스를 설치하고 이틀 동안 운영했습니다") < 0.3);
  assert.equal(alike("", ""), 0);
});
