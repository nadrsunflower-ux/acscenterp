// ============================================================
//  돈의 흐름 — 정산 화면 그림의 자료와 자리 (순수 함수)
// ------------------------------------------------------------
//  전체는 「사업 → 사람」, 사업 하나를 고르면 「성과 → 사람」. 띠의 굵기는 원이다.
//  글자가 겹치지 않게 칸마다 최소 높이를 두되, 막대와 띠의 굵기는 금액 그대로 둔다.
// ============================================================
import type { Exec, PerfItem } from "./model";
import { BIZ, BIZ_LABEL, type Biz } from "./rules";
import { wonOf, type Settlement } from "./engine";

export interface FlowNode {
  id: string;
  label: string;
  value: number;
  /** 누르면 여는 성과 · 고르는 사업 */
  item?: string;
  biz?: Biz;
  color?: string;
}
export interface FlowLink {
  from: string;
  to: string;
  value: number;
}
export interface FlowData {
  left: FlowNode[];
  right: FlowNode[];
  links: FlowLink[];
}

export const REST = "rest";

/** 사업 → 사람 (원) */
export function bizFlow(s: Settlement, execs: Exec[]): FlowData {
  return {
    left: BIZ.map((b) => ({ id: b, biz: b, label: BIZ_LABEL[b], value: execs.reduce((n, e) => n + (s.biz[b].won[e.id] ?? 0), 0) })),
    right: execs.map((e) => ({ id: e.id, label: e.name, color: e.color, value: s.people[e.id]?.won ?? 0 })),
    links: BIZ.flatMap((b) => execs.map((e) => ({ from: b, to: e.id, value: s.biz[b].won[e.id] ?? 0 }))).filter((l) => l.value > 0),
  };
}

/** 한 사업 안에서 성과 → 사람 (원). 큰 것부터 top 개, 나머지는 한 줄로 */
export function itemFlow(s: Settlement, items: Pick<PerfItem, "id" | "title">[], biz: Biz, execs: Exec[], top = 9): FlowData {
  const r = s.biz[biz];
  const won = (points: number) => wonOf(r, points);
  const byItem = new Map<string, Map<string, number>>();
  s.lines.filter((l) => l.biz === biz && l.points > 0).forEach((l) => {
    const m = byItem.get(l.item) ?? new Map<string, number>();
    m.set(l.who, (m.get(l.who) ?? 0) + won(l.points));
    byItem.set(l.item, m);
  });
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  const rows = [...byItem].map(([id, who]) => ({ id, who, value: sum(who) })).sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const head = rows.length <= top + 1 ? rows : rows.slice(0, top);
  const tail = rows.slice(head.length);
  const title = new Map(items.map((i) => [i.id, i.title]));
  const left: FlowNode[] = head.map((x) => ({ id: x.id, item: x.id, label: title.get(x.id) ?? "?", value: x.value }));
  const links: FlowLink[] = head.flatMap((x) => execs.map((e) => ({ from: x.id, to: e.id, value: x.who.get(e.id) ?? 0 })));
  if (tail.length) {
    left.push({ id: REST, label: `그 밖의 성과 ${tail.length}건`, value: tail.reduce((n, x) => n + x.value, 0) });
    execs.forEach((e) => links.push({ from: REST, to: e.id, value: tail.reduce((n, x) => n + (x.who.get(e.id) ?? 0), 0) }));
  }
  return { left, right: execs.map((e) => ({ id: e.id, label: e.name, color: e.color, value: r.won[e.id] ?? 0 })), links: links.filter((l) => l.value > 0) };
}

export interface PlacedNode extends FlowNode {
  /** 막대 자리 */
  y: number;
  h: number;
  /** 글자가 쓰는 칸 */
  top: number;
  slot: number;
}
export interface Ribbon extends FlowLink {
  y0: number;
  y1: number;
  w: number;
}
export interface FlowLayout {
  left: PlacedNode[];
  right: PlacedNode[];
  ribbons: Ribbon[];
  height: number;
}
export interface FlowSize {
  /** 전체 금액이 차지하는 높이 */
  thick: number;
  gapLeft: number;
  gapRight: number;
  minLeft: number;
  minRight: number;
}

export function layoutFlow(d: FlowData, size: FlowSize): FlowLayout {
  const total = Math.max(1, d.left.reduce((n, x) => n + x.value, 0), d.right.reduce((n, x) => n + x.value, 0));
  const k = size.thick / total;
  const tall = (nodes: FlowNode[], min: number, gap: number) => nodes.reduce((n, x) => n + Math.max(min, x.value * k), 0) + Math.max(0, nodes.length - 1) * gap;
  const height = Math.max(tall(d.left, size.minLeft, size.gapLeft), tall(d.right, size.minRight, size.gapRight));
  const place = (nodes: FlowNode[], min: number, gap: number): PlacedNode[] => {
    let top = (height - tall(nodes, min, gap)) / 2;
    return nodes.map((x) => {
      const h = x.value * k;
      const slot = Math.max(min, h);
      const out = { ...x, top, slot, h, y: top + (slot - h) / 2 };
      top += slot + gap;
      return out;
    });
  };
  const left = place(d.left, size.minLeft, size.gapLeft);
  const right = place(d.right, size.minRight, size.gapRight);
  // 띠는 양쪽 모두 상대편 순서대로 쌓아 서로 꼬이지 않게 한다
  const outAt = new Map(left.map((x) => [x.id, x.y]));
  const inAt = new Map(right.map((x) => [x.id, x.y]));
  const order = (nodes: PlacedNode[]) => new Map(nodes.map((x, i) => [x.id, i]));
  const li = order(left);
  const ri = order(right);
  const known = d.links.filter((l) => li.has(l.from) && ri.has(l.to));
  const start = new Map<FlowLink, number>();
  [...known].sort((a, b) => li.get(a.from)! - li.get(b.from)! || ri.get(a.to)! - ri.get(b.to)!).forEach((l) => {
    start.set(l, outAt.get(l.from)!);
    outAt.set(l.from, outAt.get(l.from)! + l.value * k);
  });
  const ribbons = [...known].sort((a, b) => ri.get(a.to)! - ri.get(b.to)! || li.get(a.from)! - li.get(b.from)!).map((l) => {
    const y1 = inAt.get(l.to)!;
    inAt.set(l.to, y1 + l.value * k);
    return { ...l, y0: start.get(l)!, y1, w: l.value * k };
  });
  return { left, right, ribbons, height };
}

/** 두 막대를 잇는 띠의 모양 (SVG path). 너무 가는 띠도 1px 로 보인다 */
export function ribbonPath(r: Ribbon, x0: number, x1: number): string {
  const w = Math.max(1, r.w);
  const m = (x0 + x1) / 2;
  const f = (n: number) => Math.round(n * 10) / 10;
  return `M${f(x0)},${f(r.y0)}C${f(m)},${f(r.y0)} ${f(m)},${f(r.y1)} ${f(x1)},${f(r.y1)}L${f(x1)},${f(r.y1 + w)}C${f(m)},${f(r.y1 + w)} ${f(m)},${f(r.y0 + w)} ${f(x0)},${f(r.y0 + w)}Z`;
}
