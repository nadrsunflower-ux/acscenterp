import "server-only";

// ============================================================
//  감사 셋의 답을 모은다 — 둘 이상이 함께 짚은 것만 점수에 넣는다 (순수 함수)
// ------------------------------------------------------------
//  감사의 답도 네 사람의 PC 에서 나온다. 하나의 답으로 정하면 그 PC 를 쓰는 사람이 지적을 지우거나 만들 수 있고, AI 하나가
//  잘못 본 것이 그대로 깎인다. 그래서 심사와 똑같이 셋이 저마다 보고 여기서 합친다.
//    · 깎는 것     성과마다 셋이 깎자고 한 만큼의 가운데 값. 짚지 않은 감사는 0으로 치고, 둘만 답했으면 작은 쪽
//    · 묶고 빼는 것  성과를 둘씩 견주어 둘 이상이 짚은 짝만 잇는다. 하나는 겹침, 하나는 쪼갬이라 했으면 가벼운 쪽인 쪼갬으로
//    · 묻기만 하는 것 종류와 성과가 같은 것을 둘 이상이 짚었을 때
//  한 곳만 짚은 것은 버리지 않고 따로 보인다(MonthDoc.lone). 점수에는 넣지 않는다.
//
//  다시 하는 감사에서는 지난 감사 뒤에 새로 심사한 성과에만 이번 말을 듣는다(renew). 내용이 그대로인 성과는 지난 말 그대로다 —
//  감사를 다시 부르는 것만으로 지적이 붙거나 사라지지 않게.
// ============================================================
import type { Mask } from "../blind";
import { isFresh, sortOf } from "../bundle";
import { gathered } from "../engine";
import { shortId, type Flag, type PerfItem } from "../model";
import { LEAST } from "../pcs";
import { AUDIT_MAX_CUT, FLAG_KINDS, type FlagKind } from "../rules";

/** 지적 하나 — 저장할 번호와 때를 붙이기 전 */
export type Point = Omit<Flag, "id" | "at">;
export interface Ballot {
  /** 어느 감사인가 */
  key: string;
  points: Point[];
}
const CUTS: FlagKind[] = ["exaggerated", "baseline", "prompt"];
const PAIRS: FlagKind[] = ["split", "duplicate"];
const isPair = (f: Pick<Flag, "kind">) => PAIRS.includes(f.kind);
/** 감사 하나가 한 번에 낼 수 있는 지적 */
const POINTS_MAX = 40;
const uniq = <T>(list: T[]) => [...new Set(list)];
/** 성과를 둘씩 — "번호|번호" */
const pairsIn = (ids: string[]) => [...ids].sort().flatMap((a, i, list) => list.slice(i + 1).map((b) => `${a}|${b}`));
/** 묶은 지적에서 함께 짚은 짝 */
const tiesOf = (f: Pick<Flag, "itemIds" | "ties">) => f.ties ?? pairsIn(f.itemIds);
/** 함께 짚은 짝을 덩어리로 — 덩어리 안의 모든 짝을 함께 짚은 것이 아니면 어느 짝인지 남긴다 */
const knots = (pairs: string[]) => gathered(pairs.map((x) => x.split("|"))).map((itemIds) => {
  const all = pairsIn(itemIds);
  const ties = all.filter((x) => pairs.includes(x));
  return { itemIds, ties: ties.length < all.length ? ties : undefined };
});

/**
 * 「쪼개 올림」 으로 짚은 것을 실제로 묶이는 것끼리 가른다 — 운영은 같은 사람의 운영끼리만 묶인다.
 * 묶일 짝이 없는 것은 뺀다. 화면에는 묶었다고 적히는데 점수는 그대로인 지적이 남지 않게.
 */
export function splitSets(ids: string[], live: PerfItem[], month: string): string[][] {
  const sets = new Map<string, string[]>();
  for (const id of ids) {
    const item = live.find((i) => i.id === id);
    const sort = item ? sortOf({ item, v: item.months[month].verdict }) : "";
    sets.set(sort, [...(sets.get(sort) ?? []), id]);
  }
  return [...sets.values()].filter((s) => s.length > 1 && s.some((id) => live.some((i) => i.id === id)));
}

/** 감사 하나의 답에서 쓸 수 있는 지적만 — 종류 · 성과 번호 · 깎는 비율을 코드가 다시 확인한다. 모양이 어긋나면 null */
export function pointsOf(json: unknown, { live, byNo, month, mask }: { live: PerfItem[]; byNo: Map<string, PerfItem>; month: string; mask: Mask }): Point[] | null {
  const raw = (json as { flags?: unknown } | null)?.flags;
  if (!Array.isArray(raw)) return null;
  const isLive = new Set(live.map((i) => i.id));
  return raw.slice(0, POINTS_MAX).flatMap((x): Point[] => {
    const f = (x ?? {}) as { kind?: unknown; items?: unknown; cut?: unknown; reason?: unknown; ask?: unknown };
    const kind = FLAG_KINDS.find((k) => k === f.kind);
    if (!kind) return [];
    const named = uniq((Array.isArray(f.items) ? f.items : []).flatMap((no) => byNo.get(String(no).replace(/\D/g, ""))?.id ?? []));
    // 지난달까지 셈이 끝난 성과는 묶거나 겹친 쪽으로만 짚을 수 있고, 이번 달 것이 하나는 있어야 한다
    const now = named.filter((id) => isLive.has(id));
    // 달마다 새로 세는 것에 「전부터 있던 것」 은 규칙에 없는 지적이다. 다른 성과와 한 지적에 들어 있어도 그것만 뺀다
    const ids = PAIRS.includes(kind) ? named : kind === "baseline" ? now.filter((id) => !isFresh(live.find((i) => i.id === id)!.months[month].verdict)) : now;
    if (!now.length || ids.length < (PAIRS.includes(kind) ? 2 : 1)) return [];
    const cut = CUTS.includes(kind) ? Math.round(Math.min(AUDIT_MAX_CUT, Math.max(0, Number(f.cut) || 0)) * 100) / 100 : 0;
    const words = { reason: mask.show(String(f.reason ?? "").slice(0, 400)), ask: mask.show(String(f.ask ?? "").slice(0, 300)) || undefined };
    return (kind === "split" ? splitSets(ids, live, month) : [ids]).map((itemIds) => ({ kind, itemIds, cut, ...words }));
  });
}

export interface Tally {
  flags: Point[];
  lone: Point[];
}
/** 이번 답을 들을 곳 — 성과 하나에 대한 말과, 두 성과를 함께 짚은 말 */
interface Open {
  one: (id: string) => boolean;
  two: (a: string, b: string) => boolean;
}
const ALL: Open = { one: () => true, two: () => true };
/** 종류 · 비율 · 까닭 · 짚은 감사가 같은 것은 한 줄로 */
function packed(points: Point[]): Point[] {
  const out = new Map<string, Point>();
  for (const { itemIds, ...p } of points) {
    const key = JSON.stringify([p.kind, p.cut, p.reason, p.ask, p.by]);
    out.set(key, { ...p, itemIds: uniq([...(out.get(key)?.itemIds ?? []), ...itemIds]) });
  }
  return [...out.values()];
}

/** 깎는 지적 — 성과마다 가운데 값 */
function cutsOf(ballots: Ballot[], open: Open): Tally {
  const all = ballots.map((b) => ({ key: b.key, points: b.points.filter((p) => CUTS.includes(p.kind)) }));
  const flags: Point[] = [];
  const lone: Point[] = [];
  for (const id of uniq(all.flatMap((b) => b.points.flatMap((p) => p.itemIds))).filter(open.one)) {
    // 한 감사가 한 성과를 여러 까닭으로 깎았으면 더한 것이 그 감사의 답이다 (engine.ts 의 셈과 같다)
    const told = all.map((b) => {
      const mine = b.points.filter((p) => p.itemIds.includes(id)).sort((x, y) => y.cut - x.cut);
      return { key: b.key, mine, cut: Math.min(AUDIT_MAX_CUT, mine.reduce((n, p) => n + p.cut, 0)) };
    });
    const said = told.filter((t) => t.mine.length);
    const agreed = said.length >= LEAST;
    const cut = agreed ? told.map((t) => t.cut).sort((x, y) => x - y)[(told.length - 1) >> 1] : said[0].cut;
    // 까닭은 가운데 값을 낸 감사가 적은 것으로
    const { mine } = [...said].sort((x, y) => Math.abs(x.cut - cut) - Math.abs(y.cut - cut))[0];
    (agreed ? flags : lone).push({ kind: mine[0].kind, itemIds: [id], cut, reason: uniq(mine.map((p) => p.reason)).join(" "), ask: uniq(mine.flatMap((p) => p.ask ?? [])).join(" ") || undefined, by: said.map((t) => t.key) });
  }
  return { flags: packed(flags), lone: packed(lone) };
}

/** 묶고 빼는 지적 — 성과 둘씩 */
function pairsOf(ballots: Ballot[], live: PerfItem[], month: string, open: Open): Tally {
  const rows = ballots.flatMap((b) => b.points.filter((p) => PAIRS.includes(p.kind)).map((p) => ({ key: b.key, p, pairs: pairsIn(p.itemIds) })));
  const votes = (pair: string, kinds: FlagKind[]) => uniq(rows.filter((r) => kinds.includes(r.p.kind) && r.pairs.includes(pair)).map((r) => r.key)).length;
  const every = uniq(rows.flatMap((r) => r.pairs)).filter((x) => { const [a, b] = x.split("|"); return open.two(a, b); });
  const twice = every.filter((x) => votes(x, ["duplicate"]) >= LEAST);
  const cut = every.filter((x) => !twice.includes(x) && votes(x, PAIRS) >= LEAST && splitSets(x.split("|"), live, month).length > 0);
  const held = new Set<string>();
  const flags = ([["split", cut], ["duplicate", twice]] as const).flatMap(([kind, pairs]) => knots(pairs).map(({ itemIds, ties }): Point => {
    const mine = pairsIn(itemIds);
    mine.forEach((x) => held.add(x));
    const near = rows.map((r) => ({ ...r, same: r.p.kind === kind, n: r.pairs.filter((x) => mine.includes(x)).length })).filter((r) => r.n);
    // 까닭은 같은 종류로 짚은 것 가운데 가장 많이 맞는 것으로
    const { reason, ask } = [...near].sort((a, b) => Number(b.same) - Number(a.same) || b.n - a.n)[0].p;
    return { kind, itemIds, ties, cut: 0, reason, ask, by: uniq(near.map((r) => r.key)) };
  }));
  // 함께 짚은 짝을 빼고도 남는 짝이 있으면 그 감사가 짚은 대로 보인다
  const lone = rows.filter((r) => r.pairs.some((x) => every.includes(x) && !held.has(x))).map((r) => ({ ...r.p, by: [r.key] }));
  return { flags, lone };
}

/** 묻기만 하는 지적 — 이어진 일은 앞뒤 성과 한 벌로, 나머지는 성과마다 */
function asksOf(ballots: Ballot[], open: Open): Tally {
  const rows = ballots.flatMap((b) => b.points.filter((p) => !CUTS.includes(p.kind) && !PAIRS.includes(p.kind))
    .flatMap((p) => (p.kind === "link" ? [p.itemIds] : p.itemIds.map((id) => [id])).map((itemIds) => ({ key: b.key, same: `${p.kind}|${[...itemIds].sort().join("|")}`, p: { ...p, itemIds } })))).filter((r) => r.p.itemIds.some(open.one));
  const all = uniq(rows.map((r) => r.same)).map((same): Point => {
    const mine = rows.filter((r) => r.same === same);
    return { ...mine[0].p, by: uniq(mine.map((r) => r.key)) };
  });
  const pack = (list: Point[]) => [...packed(list.filter((p) => p.kind !== "link")), ...list.filter((p) => p.kind === "link")];
  return { flags: pack(all.filter((p) => p.by!.length >= LEAST)), lone: pack(all.filter((p) => p.by!.length < LEAST)) };
}

export function tally(ballots: Ballot[], live: PerfItem[], month: string, open = ALL): Tally {
  const all = [pairsOf(ballots, live, month, open), cutsOf(ballots, open), asksOf(ballots, open)];
  return { flags: all.flatMap((t) => t.flags), lone: all.flatMap((t) => t.lone) };
}

/**
 * 지난 지적에 이번 감사를 더한다. 새로 심사한 성과(fresh)와, 그 성과가 든 짝에만 이번 말을 듣는다.
 * 그대로인 성과와 그대로인 둘 사이의 말은 지난 말 그대로다. gone = 뺀 성과
 */
export function renew(old: { flags: Flag[]; lone?: Flag[] }, ballots: Ballot[], { live, month, fresh, gone, at }: { live: PerfItem[]; month: string; fresh: Set<string>; gone: Set<string>; at: number }): { flags: Flag[]; lone: Flag[] } {
  const got = tally(ballots, live, month, { one: (id) => fresh.has(id), two: (a, b) => fresh.has(a) || fresh.has(b) });
  const still = (id: string) => !fresh.has(id) && !gone.has(id);
  const left = (list: Flag[]) => list.flatMap((f): Flag[] => {
    // 이어진 일에 대한 말은 앞뒤가 모두 그대로여야 남는다
    if (f.kind === "link") return f.itemIds.every(still) ? [f] : [];
    // 사이를 잇던 성과가 빠지면, 나머지는 함께 짚인 적이 있는 것끼리만 묶여 남는다
    if (isPair(f)) return knots(tiesOf(f).filter((x) => x.split("|").every(still))).map((k, n) => ({ ...f, ...k, id: n ? shortId() : f.id }));
    const itemIds = f.itemIds.filter(still);
    return itemIds.length ? [{ ...f, itemIds }] : [];
  });
  const [added, single] = [got.flags, got.lone].map((list) => list.map((p): Flag => ({ ...p, id: shortId(), at })));
  const inside = (f: Flag, g: Flag) => isPair(f) && isPair(g) && f.itemIds.every((id) => g.itemIds.includes(id));
  // 이번에 더 크게 묶은 것 안에 든 지난 묶음은 한 줄로 합친다
  const flags = [...left(old.flags).filter((f) => {
    const into = added.find((g) => g.kind === f.kind && inside(f, g));
    if (into?.ties) into.ties = uniq([...into.ties, ...tiesOf(f)]);
    return !into;
  }), ...added];
  const lone = [...left(old.lone ?? []).filter((f) => !single.some((g) => g.kind === f.kind && g.by?.[0] === f.by?.[0] && inside(f, g))), ...single];
  return { flags, lone: lone.filter((f) => !flags.some((g) => inside(f, g))) };
}
