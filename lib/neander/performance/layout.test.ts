// 그림 자리 계산 시험 — npm run performance:test
import assert from "node:assert/strict";
import { test } from "node:test";
import { seats, seatsWithin } from "./dots";
import { layoutFlow, ribbonPath, type FlowData } from "./flow";
import { buildStems, chainOf, ghostId, placeStem, type GraphNode } from "./graph";
import { alike } from "./model";
import { claimPoints, growPoints, splitPoints } from "./sim";
import { dice } from "./testkit";

const flow: FlowData = {
  left: [{ id: "a", label: "가", value: 500_000 }, { id: "b", label: "나", value: 300_000 }, { id: "c", label: "다", value: 0 }],
  right: [{ id: "x", label: "하나", value: 600_000 }, { id: "y", label: "둘", value: 200_000 }],
  links: [{ from: "a", to: "x", value: 400_000 }, { from: "a", to: "y", value: 100_000 }, { from: "b", to: "x", value: 200_000 }, { from: "b", to: "y", value: 100_000 }],
};
const size = { thick: 240, gapLeft: 10, gapRight: 20, minLeft: 30, minRight: 44 };

test("흐름 그림: 막대 굵기는 금액 그대로이고 띠가 막대를 빈틈없이 채운다", () => {
  const l = layoutFlow(flow, size);
  assert.ok(Math.abs(l.left[0].h - 150) < 1e-9 && Math.abs(l.left[1].h - 90) < 1e-9 && l.left[2].h === 0);
  for (const n of [...l.left, ...l.right]) {
    const mine = l.ribbons.filter((r) => r.from === n.id || r.to === n.id);
    const at = mine.map((r) => (r.from === n.id ? r.y0 : r.y1)).sort((a, b) => a - b);
    assert.ok(Math.abs(mine.reduce((s, r) => s + r.w, 0) - n.h) < 1e-6, n.id);
    if (at.length) assert.ok(Math.abs(at[0] - n.y) < 1e-6);
    assert.ok(n.y >= n.top - 1e-9 && n.y + n.h <= n.top + n.slot + 1e-9);
    assert.ok(n.top >= -1e-9 && n.top + n.slot <= l.height + 1e-9);
  }
  for (const side of [l.left, l.right]) side.slice(1).forEach((n, i) => assert.ok(n.top >= side[i].top + side[i].slot));
  assert.match(ribbonPath(l.ribbons[0], 0, 100), /^M0,.*Z$/);
});

test("심사 셋의 점 그림: 가로 자리는 그대로 두고 어느 두 점도 겹치지 않는다. 많아도 줄 높이를 넘지 않는다", () => {
  assert.deepEqual(seats([10, 40], 10), [0, 0], "떨어져 있으면 옮기지 않는다");
  assert.deepEqual(seats([10, 10, 10], 10), [0, -10, 10]);
  const roll = dice(7);
  for (let t = 0; t < 40; t++) {
    const xs = Array.from({ length: 60 }, () => 80 + 230 * roll());
    const dy = seats(xs, 10);
    xs.forEach((x, i) => xs.slice(0, i).forEach((y, j) => assert.ok(Math.hypot(x - y, dy[i] - dy[j]) > 10 - 1e-5)));
    assert.ok(Math.max(...seatsWithin(xs, 44).map(Math.abs)) <= 44);
  }
});

const L = (id: string, from: string, to?: string, toText?: string, createdAt = 1, via?: string) => ({ id, from, to, toText, createdAt, via });
const GAP = 14;
const tall = (n: GraphNode) => (n.kind === "bend" ? 12 : n.id.length * 4 + 40);
/** 칸마다 겹치지 않고 바닥을 넘지 않는가 */
const check = (links: ReturnType<typeof L>[], ids: string[]) => buildStems(links, new Set(ids)).map((x) => placeStem(x, tall, GAP)).map((s) => {
  const at = new Map(s.nodes.map((n) => [n.id, n]));
  s.edges.forEach((e) => assert.ok(at.get(e.from)!.col < at.get(e.to)!.col));
  for (let c = 0; c < s.cols; c++) {
    const col = s.nodes.filter((n) => n.col === c).sort((a, b) => a.y - b.y);
    col.slice(1).forEach((n, i) => assert.ok(n.y >= col[i].y + col[i].h + GAP - 1e-6));
    col.forEach((n) => assert.ok(n.y >= -1e-6 && n.y + n.h <= s.height + 1e-6));
  }
  return s;
});

test("이어진 일 지도: 원인은 왼쪽, 결과는 오른쪽, 겹치지 않는다", () => {
  const links = [L("1", "sba", "ceo"), L("2", "bid", "ceo"), L("3", "ceo", "deal"), L("4", "video", "deal"), L("5", "sba", "deal"), L("6", "game", undefined, "교육 신청"), L("7", "study", "game")];
  const stems = check(links, ["sba", "bid", "ceo", "deal", "video", "game", "study"]);
  assert.equal(stems.length, 2);
  const big = stems[0];
  assert.deepEqual(big.ends, ["deal"]);
  assert.equal(big.nodes.filter((n) => n.kind === "bend").length, 1, "두 칸을 건너는 선에는 지나갈 자리가 하나 생긴다");
  assert.ok(stems[1].nodes.some((n) => n.id === ghostId("교육 신청") && n.kind === "ghost"));
  const c = chainOf(big, "ceo");
  assert.deepEqual([...c.nodes].sort(), ["bid", "ceo", "deal", "sba"]);
  assert.ok(!c.edges.has("4"));
});

test("이어진 일 지도: 서로를 가리키는 고리가 있어도 멈추지 않는다", () => {
  const s = buildStems([L("1", "a", "b", undefined, 1), L("2", "b", "a", undefined, 2), L("3", "a", "a", undefined, 3), L("4", "a", "없는 성과")], new Set(["a", "b"]));
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].edges.map((e) => e.id), ["1"]);
});
test("이어진 일 지도: 점수가 옮겨 간 연결은 늘 그린다 — 빠지는 것은 계산에서 쓰지 않은 쪽이다", () => {
  const ids = new Set(["a", "b", "c"]);
  // 먼저 단 b→a 는 「확인 안 됨」 이라 점수를 옮기지 않았다
  const loop = [L("old", "b", "a", undefined, 1), L("real", "a", "b", undefined, 2), L("next", "b", "c", undefined, 3)];
  const drawn = (used: string[]) => buildStems(loop, ids, () => 1, new Set(used))[0].edges.map((e) => e.id).sort();
  assert.deepEqual(drawn([]), ["next", "old"]);
  assert.deepEqual(drawn(["real", "next"]), ["next", "real"]);
  // 같은 둘을 두 번 이었으면 점수가 옮겨 간 것을 그린다
  const twice = [L("weak", "a", "b", undefined, 1), L("strong", "a", "b", undefined, 2)];
  assert.deepEqual(buildStems(twice, ids, () => 1, new Set(["strong"]))[0].edges.map((e) => e.id), ["strong"]);
});
test("이어진 일 지도: 같은 사람을 거쳐 같은 결과로 간 일은 그 사람에서 한 번 모이고, 빠지는 연결이 없다", () => {
  const links = [L("1", "a", "z", undefined, 1, "협력사 대표"), L("2", "b", "z", undefined, 2, "협력사 대표"), L("3", "c", "z", undefined, 3, "다른 사람"), L("4", "a", "y", undefined, 4, "협력사 대표"), L("5", "b", undefined, "내년 입찰", 5, "협력사 대표"), L("6", "c", undefined, "내년 입찰", 6, "협력사 대표")];
  const [s, ...rest] = check(links, ["a", "b", "c", "y", "z"]);
  assert.equal(rest.length, 0);
  assert.deepEqual(s.nodes.filter((n) => n.kind === "via").map((n) => n.label), ["협력사 대표", "협력사 대표"]);
  // 사람을 거친 선은 두 토막이라 두 번, 곧장 간 선은 한 번
  const times = new Map<string, number>();
  s.edges.forEach((e) => e.links.forEach((l) => times.set(l, (times.get(l) ?? 0) + 1)));
  assert.deepEqual(Object.fromEntries(times), { 1: 2, 2: 2, 3: 1, 4: 1, 5: 2, 6: 2 });
  assert.ok(chainOf(s, "a").nodes.has("z"));
});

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
