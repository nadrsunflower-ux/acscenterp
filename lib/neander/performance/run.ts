// ============================================================
//  성과 관리 — 여러 건을 한 줄로 (이어 올린 수량 · 제곱합 · 나눠 갖기)
// ------------------------------------------------------------
//  이어서 올린 것은 한꺼번에 올린 것과 똑같이 잰다. 다만
//    · 이어 붙인 것이 형편없어도, 그것을 올리기 전보다 줄지는 않는다
//    · 나중 조각의 크기를 훨씬 크게 보았더라도, 따로 올린 것을 더한 값보다 커지지는 않는다
//    · 점수는 사람마다 늘린 양의 제곱근과 품질대로 나눈다 — 여기서도 네 배를 만들어야 몫이 두 배다
//    · 저마다 제 것만 따로 올렸을 때보다 더 가져가지는 못한다. 뒤에 온 사람이 틀로 찍어 양을 크게 늘려도
//      처음 만든 사람의 몫이 묻히지 않는다
// ============================================================
import { sameCount } from "./content";
import type { PerfItem, Verdict } from "./model";
import { capOf, type PerfType } from "./rules";

export interface Part {
  item: PerfItem;
  v: Verdict;
  /** 지금 상태 전체의 점수 */
  full: number;
  /** 지난달에도 심사한 성과인가 */
  known: boolean;
}
/** 점수를 나눠 가질 한 줄 — w 는 점수의 제곱이고, split 은 그 줄을 만든 성과들의 무게 */
export interface Row {
  w: number;
  split: [Part, number][];
}
/** 이어서 올린 한 줄 */
interface Run {
  type: PerfType;
  /** 이번 달에 새로 한 점수 */
  fresh: number;
  /** 크기가 유형의 천장까지 찼을 때의 점수 */
  roof: number;
  split: [Part, number][];
}

export const sum = (a: number[]) => a.reduce((n, x) => n + x, 0);
export const hyp = (a: number[]) => Math.hypot(...a);
export function group<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  rows.forEach((r) => (out.get(key(r)) ?? out.set(key(r), []).get(key(r))!).push(r));
  return out;
}
/** 하나라도 겹치는 묶음끼리 이어 붙인다 — 가와 나, 나와 다가 같은 일이면 셋이 같은 일이다 */
export function gathered(groups: string[][]): string[][] {
  const out: Set<string>[] = [];
  groups.forEach((g) => {
    const near = out.filter((s) => g.some((id) => s.has(id)));
    near.forEach((s) => out.splice(out.indexOf(s), 1));
    out.push(new Set([...near.flatMap((s) => [...s]), ...g]));
  });
  return out.map((s) => [...s]);
}
/** 크기 1점에 붙는 값 — 품질 × 단계 × 근거 */
export const unitOf = (p: Part) => (p.v.size > 0 ? p.full / p.v.size : 0);
/** 이 일을 이끈 사람 — 심사가 본 몫이 가장 큰 사람. 자잘한 몫으로 사람을 끼워 넣어도 바뀌지 않는다 */
export const leadOf = (p: Pick<Part, "item" | "v">) => [...p.item.people].sort((a, b) => (p.v.shares[b.id] ?? 0) - (p.v.shares[a.id] ?? 0))[0]?.id ?? "";

const qtyOf = (p: Part) => p.item.qty[0];
const fromOf = (p: Part) => qtyOf(p)?.before ?? 0;
const upTo = (p: Part) => qtyOf(p)?.after ?? 0;
/** 앞에서 센 것의 끝이나 그 뒤부터 이어 센 것인가 — 앞의 것도 수로 잰 것일 때만 */
const follows = (last: Part, p: Part) =>
  p.v.alreadyFrom === "qty" && !!qtyOf(last) && fromOf(p) >= upTo(last) && sameCount(qtyOf(last), qtyOf(p)) && (last.v.alreadyFrom === "qty" || !fromOf(last));
/** 전부터 있던 수 가운데 이번 달에 단계가 오른 몫 (0~1) */
const roseOf = (p: Part) => (fromOf(p) > 0 ? 1 - p.v.already / (fromOf(p) / upTo(p)) : 0);

/** 잇달아 센 조각들을 한꺼번에 올린 것으로 놓았을 때 — 이번 달에 새로 한 점수와 그 천장 */
function atOnce(list: Part[], own: (p: Part) => number): Pick<Run, "fresh" | "roof"> {
  const [first] = list;
  // 크기는 다 만든 지금의 것으로 똑같이 놓는다 — 먼저 만든 조각이 그때 작았다고 덜 받지 않게
  const top = Math.max(...list.map((p) => p.v.size));
  const cap = Math.max(...list.map((p) => capOf(p.v.type, p.v.stage)));
  const [from, to] = [fromOf(first), upTo(list[list.length - 1])];
  // 조각마다 제 품질로, 전체에서 늘어난 크기만큼. 첫 조각은 전부터 있던 것의 단계가 이번 달에 올랐으면 그 몫도 함께
  const grew = (p: Part) => ((1 - from / to) * (Math.sqrt(upTo(p)) - Math.sqrt(fromOf(p)))) / (Math.sqrt(to) - Math.sqrt(from));
  const fresh = list.length === 1 ? first.full - own(first) : sum(list.map((p, i) => unitOf(p) * top * (grew(p) + (i ? 0 : (from / to) * roseOf(p)))));
  return { fresh, roof: fresh > 0 ? (fresh * cap) / top : 0 };
}
/** 이어 센 것끼리 줄을 세운다. own 은 그 성과에서 지난달까지 센 점수 */
export function runsOf(parts: Part[], own: (p: Part) => number): Run[] {
  const chains: Part[][] = [];
  for (const p of [...parts].sort((a, b) => fromOf(a) - fromOf(b) || upTo(a) - upTo(b) || a.item.id.localeCompare(b.item.id))) {
    const prev = chains.filter((c) => follows(c[c.length - 1], p)).sort((a, b) => upTo(b[b.length - 1]) - upTo(a[a.length - 1]) || fromOf(a[0]) - fromOf(b[0]))[0];
    if (prev) prev.push(p);
    else chains.push([p]);
  }
  /** 따로 올렸을 때 이번 달에 새로 한 점수 */
  const alone = (p: Part) => p.full - own(p);
  return chains.map((chain) => {
    const type = chain[0].v.type;
    if (chain.length === 1) return { type, ...atOnce(chain, own), split: [[chain[0], 1]] };
    const best = chain.flatMap((_, i) => chain.slice(i).map((_p, n) => atOnce(chain.slice(i, i + n + 1), own))).reduce((a, b) => (b.fresh > a.fresh ? b : a));
    // 사람마다 늘린 양을 모아 제곱근으로 — 제 것을 잘게 나눠 올려도 몫이 커지지 않고, 누가 먼저 적었는지는 상관없다
    const did = new Map(chain.map((p, i) => [p, unitOf(p) ** 2 * (upTo(p) - fromOf(p) + (i ? 0 : fromOf(p) * roseOf(p) ** 2))]));
    const teams = [...group(chain, leadOf).values()].map((mine) => ({ mine, all: sum(mine.map((p) => did.get(p)!)) }));
    const fresh = Math.min(best.fresh, sum(chain.map(alone)));
    const got = pour(fresh, teams.map(({ mine, all }) => ({ w: Math.sqrt(all), most: teams.length > 1 ? hyp(runsOf(mine, own).map((r) => r.fresh)) : fresh })));
    const split = teams.flatMap(({ mine }, n) => pour(got[n], mine.map((p) => ({ w: did.get(p)!, most: alone(p) }))).map((x, k): [Part, number] => [mine[k], x]));
    // 저마다 제 몫의 끝까지 찼으면 줄의 점수도 거기까지다 — 남은 것이 비율대로 다시 붙어 혼자였을 때보다 커지지 않게
    return { type, fresh: Math.min(fresh, sum(split.map(([, x]) => x))), roof: best.roof, split };
  });
}
/** 한 덩어리로 합칠 줄들. 돈으로 재지 않는 유형은 몇 건으로 나눠 올려도 천장이 하나다 */
export const asRows = (runs: Run[]): Row[] =>
  [...group(runs, (r) => r.type).values()].flatMap((same) => {
    const all = hyp(same.map((r) => r.fresh));
    const got = Math.min(all, Math.max(...same.map((r) => r.roof)));
    return same.map((r) => ({ w: all > 0 ? ((r.fresh * got) / all) ** 2 : 0, split: r.split }));
  });
/** 줄들을 한 번에 잰 점수 */
export const jointly = (rows: Row[]) => Math.sqrt(sum(rows.map((r) => r.w)));
/** 고른 줄들은 바닥(under)을 넘은 만큼만 — 나머지 줄은 그대로 둔다 */
export function over(rows: Row[], under: number, pick: (r: Row) => boolean): Row[] {
  const all = jointly(rows.filter(pick));
  const left = all > 0 && under > 0 ? (Math.hypot(all, under) - under) / all : 1;
  return rows.map((r) => (left < 1 && pick(r) ? { ...r, w: r.w * left ** 2 } : r));
}

/**
 * 이번 달에 계약을 올린 사람(owners)은 그 계약을 올리지 않았을 때(was)보다 덜 받지 않는다.
 * 여럿이 같은 이름을 쓰면 다시 나누는 사이에 남에게 옮겨 갈 수 있어, 그때보다 더 받게 된 사람에게서 그만큼 되돌린다.
 */
export function giveBack(list: { part: Part; now: number; was: number; most: number }[], owners: Set<string>): number[] {
  const teams = [...group(list.map((x, i) => ({ ...x, i })), (x) => leadOf(x.part))].map(([who, mine]) => ({ mine, now: sum(mine.map((x) => x.now)), short: 0, over: 0, who }));
  teams.forEach((t) => {
    const gap = sum(t.mine.map((x) => x.was)) - t.now;
    // 저마다 제 점수까지만 받으므로, 받을 자리보다 많이 걷지는 않는다
    if (gap > 0 && owners.has(t.who)) t.short = Math.min(gap, Math.max(0, sum(t.mine.map((x) => Math.max(x.most, x.now))) - t.now));
    else t.over = Math.min(t.now, Math.max(0, -gap));
  });
  const need = sum(teams.map((t) => t.short));
  const spare = sum(teams.map((t) => t.over));
  const out = list.map((x) => x.now);
  if (need < 1e-9 || spare < 1e-9) return out;
  const move = Math.min(1, need / spare);
  teams.forEach((t) => {
    if (t.over) t.mine.forEach((x) => (out[x.i] = x.now * (1 - (t.over * move) / t.now)));
    if (t.short) pour(t.now + t.short * Math.min(1, spare / need), t.mine.map((x) => ({ w: x.now || x.was, most: x.most }))).forEach((n, k) => (out[t.mine[k].i] = n));
  });
  return out;
}

/** 점수를 무게(w)대로 나눈다. 따로 쟀을 때의 값(most)을 넘는 곳은 거기서 멈추고, 남은 것을 나머지가 나눠 가진다. 모두 찼으면 거기까지다 */
export function pour(gain: number, list: { w: number; most: number }[]): number[] {
  const out = list.map(() => 0);
  let open = list.map((_, i) => i).filter((i) => list[i].w > 0);
  let left = Math.max(0, gain);
  while (open.length) {
    const all = sum(open.map((i) => list[i].w));
    const brim = open.filter((i) => (left * list[i].w) / all > list[i].most * (1 + 1e-9));
    if (!brim.length) {
      open.forEach((i) => (out[i] = (left * list[i].w) / all));
      break;
    }
    brim.forEach((i) => (out[i] = list[i].most));
    left = Math.max(0, left - sum(brim.map((i) => out[i])));
    open = open.filter((i) => !brim.includes(i));
  }
  return out;
}
