// ============================================================
//  이어진 일 지도 — 무엇이 무엇을 도왔는지 왼쪽에서 오른쪽으로 놓는다 (순수 함수)
// ------------------------------------------------------------
//  이어진 성과끼리 한 「줄기」 로 묶고, 결과가 맨 오른쪽에 서게 칸을 정한다.
//  같은 사람 · 회사를 거쳐 같은 결과로 간 선이 둘 이상이면 그 이름을 가운데 세워 한 번 모은다.
//  칸을 건너뛰는 선은 사이 칸에 지나갈 자리(bend)를 만들어 다른 성과를 덮지 않게 한다.
//
//  buildStems 는 모양만, placeStem 은 자리만 정한다 — 칸의 너비를 알아야 글이 몇 줄인지 알고,
//  몇 줄인지 알아야 높이를 정할 수 있어서 둘로 나눴다.
// ============================================================
import type { PerfLink } from "./model";

export interface GraphNode {
  id: string;
  /** ghost — 아직 성과가 되지 않은 앞날의 결과 · via — 사이에 있는 사람이나 회사 */
  kind: "item" | "ghost" | "via" | "bend";
  label?: string;
  col: number;
  y: number;
  h: number;
}
export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** 이 선에 담긴 연결들 — 사람을 거쳐 모인 선은 여럿이다 */
  links: string[];
  /** 지나가는 자리 (양 끝은 빼고) */
  bends: string[];
}
export interface Stem {
  id: string;
  /** 맨 끝의 결과들 */
  ends: string[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  cols: number;
  height: number;
}
export const ghostId = (text: string) => `ghost:${text}`;

type Link = Pick<PerfLink, "id" | "from" | "to" | "toText" | "via" | "createdAt">;
type Raw = Pick<GraphEdge, "id" | "from" | "to" | "links">;

/** used 는 계산에서 점수가 실제로 옮겨 간 연결 */
export function buildStems(links: Link[], ids: Set<string>, weight: (id: string) => number = () => 1, used: Set<string> = new Set()): Stem[] {
  // 고리를 만드는 연결과 같은 둘을 또 이은 것은 한 번만 그린다. 점수가 옮겨 간 선부터 놓아, 빠지는 것은 늘 계산에서 쓰지 않은 쪽이다
  const seen = new Map<string, string[]>();
  const reaches = (a: string, b: string): boolean => a === b || (seen.get(a) ?? []).some((n) => reaches(n, b));
  const early = (a: Link, b: Link) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  const label = new Map<string, string>();
  const plain = [...links].sort((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)) || early(a, b)).flatMap((l) => {
    const to = l.to ? (ids.has(l.to) ? l.to : undefined) : l.toText ? ghostId(l.toText) : undefined;
    if (!ids.has(l.from) || !to || reaches(to, l.from) || (seen.get(l.from) ?? []).includes(to)) return [];
    if (to.startsWith("ghost:")) label.set(to, l.toText!);
    seen.set(l.from, [...(seen.get(l.from) ?? []), to]);
    return [{ l, to }];
  }).sort((a, b) => early(a.l, b.l)).map(({ l, to }): Raw & { via?: string } => ({ id: l.id, from: l.from, to, links: [l.id], via: l.via }));

  // 같은 사람을 거쳐 같은 결과로 간 선은 그 사람에서 한 번 모인다
  const through = new Map<string, typeof plain>();
  plain.forEach((e) => e.via && through.set(`via:${e.via}:${e.to}`, [...(through.get(`via:${e.via}:${e.to}`) ?? []), e]));
  const edges: Raw[] = plain.filter((e) => !e.via || through.get(`via:${e.via}:${e.to}`)!.length < 2).map(({ via: _via, ...e }) => e);
  const people = new Set<string>();
  through.forEach((group, key) => {
    if (group.length < 2) return;
    people.add(key);
    label.set(key, group[0].via!);
    group.forEach((e) => edges.push({ id: e.id, from: e.from, to: key, links: e.links }));
    edges.push({ id: key, from: key, to: group[0].to, links: group.flatMap((e) => e.links) });
  });

  // 이어진 것끼리 한 줄기
  const parent = new Map<string, string>();
  const top = (k: string): string => {
    const p = parent.get(k) ?? k;
    return p === k ? k : top(p);
  };
  edges.forEach((e) => parent.set(top(e.from), top(e.to)));
  const groups = new Map<string, { nodes: Set<string>; edges: Raw[] }>();
  edges.forEach((e) => {
    const g = groups.get(top(e.from)) ?? { nodes: new Set<string>(), edges: [] };
    g.nodes.add(e.from).add(e.to);
    g.edges.push(e);
    groups.set(top(e.from), g);
  });

  const kind = (id: string): GraphNode["kind"] => (people.has(id) ? "via" : id.startsWith("ghost:") ? "ghost" : "item");
  const stems = [...groups.entries()].map(([id, g]) => shapeOf(id, [...g.nodes], g.edges, kind, label));
  const heavy = (s: Stem) => s.nodes.filter((n) => n.kind === "item").reduce((n, x) => n + weight(x.id), 0);
  return stems.sort((a, b) => b.nodes.length - a.nodes.length || heavy(b) - heavy(a) || a.id.localeCompare(b.id));
}

function shapeOf(id: string, names: string[], edges: Raw[], kind: (id: string) => GraphNode["kind"], label: Map<string, string>): Stem {
  const next = new Map<string, string[]>();
  edges.forEach((e) => next.set(e.from, [...(next.get(e.from) ?? []), e.to]));
  // 끝에서 몇 걸음 떨어졌나 — 가장 먼 길로 센다
  const far = new Map<string, number>();
  const steps = (n: string): number => {
    const got = far.get(n);
    if (got !== undefined) return got;
    const v = Math.max(0, ...(next.get(n) ?? []).map((x) => steps(x) + 1));
    far.set(n, v);
    return v;
  };
  names.forEach(steps);
  const cols = Math.max(...names.map((n) => far.get(n)!)) + 1;
  const colOf = (n: string) => cols - 1 - far.get(n)!;
  const nodes: GraphNode[] = names.map((n) => ({ id: n, kind: kind(n), label: label.get(n), col: colOf(n), y: 0, h: 0 }));
  const drawn = edges.map((e): GraphEdge => {
    const bends: string[] = [];
    for (let c = colOf(e.from) + 1; c < colOf(e.to); c++) {
      const bend = `bend:${e.id}:${c}`;
      nodes.push({ id: bend, kind: "bend", col: c, y: 0, h: 0 });
      bends.push(bend);
    }
    return { ...e, bends };
  });
  return { id, ends: names.filter((n) => !far.get(n)), nodes, edges: drawn, cols, height: 0 };
}

/** 위아래 자리 잡기 — 선이 덜 엇갈리게 줄을 세우고, 겹치지 않게 이웃 높이로 다가간다 */
export function placeStem(stem: Stem, heightOf: (n: GraphNode) => number, gap: number): Stem {
  const nodes = new Map(stem.nodes.map((n) => [n.id, { ...n, h: heightOf(n) }]));
  const near = new Map<string, string[]>();
  const touch = (a: string, b: string) => {
    near.set(a, [...(near.get(a) ?? []), b]);
    near.set(b, [...(near.get(b) ?? []), a]);
  };
  stem.edges.forEach((e) => [e.from, ...e.bends, e.to].reduce((a, b) => (touch(a, b), b)));
  const layers = Array.from({ length: stem.cols }, (_, c) => [...nodes.values()].filter((n) => n.col === c));

  const rank = new Map<string, number>();
  const stamp = () => layers.forEach((l) => l.forEach((n, i) => rank.set(n.id, l.length > 1 ? i / (l.length - 1) : 0.5)));
  stamp();
  const mean = (n: GraphNode, side: number) => {
    const xs = (near.get(n.id) ?? []).filter((m) => Math.sign(nodes.get(m)!.col - n.col) === side).map((m) => rank.get(m)!);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : rank.get(n.id)!;
  };
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? -1 : 1;
    (side > 0 ? [...layers].reverse() : layers).forEach((l) => {
      const key = new Map(l.map((n) => [n.id, mean(n, side)]));
      l.sort((a, b) => key.get(a.id)! - key.get(b.id)! || rank.get(a.id)! - rank.get(b.id)!);
      stamp();
    });
  }
  const tall = (l: GraphNode[]) => l.reduce((n, x) => n + x.h, 0) + Math.max(0, l.length - 1) * gap;
  const height = Math.max(...layers.map(tall));
  layers.forEach((l) => {
    let y = (height - tall(l)) / 2;
    l.forEach((n) => {
      n.y = y;
      y += n.h + gap;
    });
  });
  const mid = (n: GraphNode) => n.y + n.h / 2;
  for (let i = 0; i < 12; i++) {
    (i % 2 ? layers : [...layers].reverse()).forEach((l) => {
      l.forEach((n) => {
        const xs = (near.get(n.id) ?? []).map((m) => mid(nodes.get(m)!));
        if (xs.length) n.y += (xs.reduce((a, b) => a + b, 0) / xs.length - mid(n)) * 0.6;
      });
      settleLayer(l, height, gap);
    });
  }
  return { ...stem, nodes: [...nodes.values()], height };
}

/** 겹치지 않게 밀고, 바닥을 넘으면 되민다 */
function settleLayer(l: GraphNode[], height: number, gap: number) {
  let floor = 0;
  l.forEach((n) => {
    n.y = Math.max(n.y, floor);
    floor = n.y + n.h + gap;
  });
  let ceil = height;
  [...l].reverse().forEach((n) => {
    n.y = Math.min(n.y, ceil - n.h);
    ceil = n.y - gap;
  });
}

/** 한 성과에서 앞뒤로 닿는 모든 성과 · 선 */
export function chainOf(stem: Stem, id: string): { nodes: Set<string>; edges: Set<string> } {
  const nodes = new Set([id]);
  const edges = new Set<string>();
  const walk = (at: string, forward: boolean) => stem.edges.filter((e) => (forward ? e.from : e.to) === at).forEach((e) => {
    edges.add(e.id);
    const to = forward ? e.to : e.from;
    if (!nodes.has(to)) {
      nodes.add(to);
      walk(to, forward);
    }
  });
  walk(id, true);
  walk(id, false);
  return { nodes, edges };
}
