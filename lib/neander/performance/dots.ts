// ============================================================
//  겹치는 점 비켜 앉히기 — 심사 기록의 「심사 셋은 얼마나 달랐나」 (순수 함수)
// ============================================================

/** 가로 자리는 값이라 건드리지 않고, 겹치면 가운데에서 가장 가까운 빈자리로 위나 아래로 옮긴다. gap 은 점 사이의 거리 */
export function seats(xs: number[], gap: number): number[] {
  const put: { x: number; y: number }[] = [];
  const out = new Array<number>(xs.length);
  xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x || a.i - b.i).forEach(({ x, i }) => {
    const near = put.filter((p) => Math.abs(p.x - x) < gap);
    const spots = [0, ...near.flatMap((p) => [-1, 1].map((side) => p.y + side * Math.sqrt(gap ** 2 - (p.x - x) ** 2)))];
    const free = spots.filter((y) => near.every((p) => Math.hypot(p.x - x, p.y - y) > gap - 1e-6));
    const y = free.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)[0];
    put.push({ x, y });
    out[i] = y;
  });
  return out;
}

/** 줄이 너무 높아지지 않게 — 점이 많으면 조금씩 좁혀 앉힌다 */
export const seatsWithin = (xs: number[], cap: number): number[] =>
  [10, 8, 6].map((gap) => seats(xs, gap)).find((dy) => Math.max(0, ...dy.map(Math.abs)) <= cap) ?? seats(xs, 4);
