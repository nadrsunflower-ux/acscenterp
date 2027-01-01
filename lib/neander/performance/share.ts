// ============================================================
//  성과 관리 — 한 성과의 점수를 누가 얼마나 갖나 (순수 함수)
// ------------------------------------------------------------
//    몫      함께 한 사람이 모두 확인했으면 합의한 비율, 아니면 심사 셋의 가운데 값. 네 사람 밖의 몫은 먼저 뺀다
//    운영    쓴 날로 재므로 사람마다 따로 잰다. 한 사람이 맡은 것 가운데 이름이 같은 것은 누가 이끌었든 제곱합으로 모으고,
//            한두 시간짜리는 이름이 달라도 같은 사업이면 모은다. 맡은 것을 다 합쳐 한 달에 크기 10점까지다. 하던 일을 여러
//            이름으로 나눠도 쓸 수 있는 날은 같다. 함께 맡은 운영에서 한 사람이 하나를 더 올리거나 그 사람의 한 달이 찼다고
//            옆 사람의 점수까지 줄지 않는다
// ============================================================
import { allConfirmed, isUnknown, type PerfItem, type Verdict } from "./model";
import { OPS_MONTH, SIZE_POINTS } from "./rules";
import { gathered, group, hyp, sum, unitOf, type Part } from "./run";

/** 합이 total 이 되게 비율대로. 모두 0 이면 똑같이 나눈다 */
export function scaleTo(v: Record<string, number>, total: number): Record<string, number> {
  const keys = Object.keys(v);
  const all = sum(Object.values(v));
  return Object.fromEntries(keys.map((k) => [k, all > 0 ? (v[k] / all) * total : keys.length ? total / keys.length : 0]));
}

type Shared = Pick<PerfItem, "people" | "confirms" | "other" | "otherWho">;
/**
 * 네 사람 밖의 몫 (0~100) — 심사가 본 만큼은 늘 뺀다. 적어 낸 것이 더 크면 함께 한 사람이 모두 맞다고 했을 때 그만큼 뺀다.
 * 한 사람이 혼자 「대부분 직원이 했다」 고 적어 다른 사람의 몫을 줄이지 못하게. 누가 했는지 확인 중이라고 적은 몫은 밝혀질 때까지 비워 둔다.
 * 혼자 한 일이면 적은 만큼 바로 비우고, 여럿이 한 일이면 이것도 심사가 본 만큼만 비우다가 모두 맞다고 했을 때 적은 만큼 비운다.
 */
export const otherOf = (item: Shared, v: Pick<Verdict, "other">) => Math.max(v.other, allConfirmed(item) || (item.people.length === 1 && isUnknown(item.otherWho)) ? item.other : 0);
/** 이 성과의 점수를 나누는 몫 (0~1) — 참여자가 모두 확인했으면 네 사람 사이 비율은 합의한 대로 */
export function sharesOf(item: Shared, v: Pick<Verdict, "shares" | "other">): Record<string, number> {
  const agreed = item.people.length > 1 && allConfirmed(item);
  const from = scaleTo(agreed ? Object.fromEntries(item.people.map((p) => [p.id, p.claim])) : v.shares, 100 - otherOf(item, v));
  return Object.fromEntries(Object.entries(from).map(([k, n]) => [k, n / 100]));
}

/** 사람마다 따로 잰 운영 한 건 */
export interface Monthly {
  merged: number;
  /** 누구에게든 이것과 함께 잰 운영과 그 까닭 */
  mates: string[];
  by?: "name" | "small";
  /** 사람마다 줄어든 만큼이 달라 몫이 달라졌을 때만 — 센 점수를 실제로 나눠 갖는 비율 (0~1) */
  paid?: Record<string, number>;
  /** 한 달 치가 찬 사람 */
  monthFull?: string[];
}
/** 네 사람 밖의 몫 — 함께 재기는 하지만 한 달 천장은 없다 */
const OUTSIDE = "";
/** 운영을 사람마다 재어 한 달 치까지만 센다. 넘친 사람의 몫만 줄고, 성과의 점수는 그만큼 낮아진다. ties 는 감사가 한 일로 묶은 것들이다 */
export function byMonth(list: Part[], ties: string[][]): Monthly[] {
  const rows = list.map((part, at) => {
    const share = sharesOf(part.item, part.v);
    return {
      at, id: part.item.id, root: part.item.root, biz: part.v.biz, tiny: part.v.size <= SIZE_POINTS[0], full: part.full, unit: unitOf(part),
      share, all: { ...share, [OUTSIDE]: Math.max(0, 1 - sum(Object.values(share))) } as Record<string, number>,
    };
  });
  /** 성과마다 사람마다 받는 점수 */
  const got = rows.map((): Record<string, number> => ({}));
  const mates = rows.map(() => new Set<string>());
  const named = new Set<number>();
  const brim = new Set<string>();
  for (const who of new Set(rows.flatMap((r) => Object.keys(r.all)))) {
    const own = rows.map((r) => ({ ...r, points: r.full * (r.all[who] ?? 0) })).filter((r) => r.points > 0);
    // 같은 이름에 이 사람의 더 큰 운영이 있으면 자잘한 것도 거기에 모은다
    const isCrumb = (r: (typeof own)[number]) => r.tiny && own.every((q) => q.root !== r.root || (q.tiny && q.biz === r.biz));
    const sets = [...group(own, (r) => (isCrumb(r) ? `small|${r.biz}` : `name|${r.root}`)).values()].map((same) => same.map((r) => r.id));
    const mine = gathered([...sets, ...ties.map((ids) => own.filter((r) => ids.includes(r.id)).map((r) => r.id)).filter((ids) => ids.length > 1)])
      .map((ids) => own.filter((r) => ids.includes(r.id)))
      .map((same) => ({ same, points: hyp(same.map((r) => r.points)) }));
    mine.forEach(({ same }) => same.forEach((r) => {
      same.forEach((q) => q !== r && mates[r.at].add(q.id));
      if (same.length > 1 && !same.every(isCrumb)) named.add(r.at);
    }));
    // 값진 일부터 한 건씩 크기 10점을 채웠을 때의 점수가 천장이다. 한 묶음으로 잰 것도 저마다 제 크기만큼 날을 쓴 일이라 따로 채운다 —
    // 자잘하고 값진 일을 큰일과 같은 이름으로 붙이거나 남의 좋은 일에 1%만 걸쳐 천장을 높일 수 없고, 하나를 더 올렸다고 합계가 줄지도 않는다
    let room = OPS_MONTH;
    const most = sum([...own].sort((a, b) => b.unit - a.unit).map((r) => {
      const size = Math.min(room, r.points / r.unit);
      room -= size;
      return size * r.unit;
    }));
    const all = sum(mine.map((x) => x.points));
    const keep = who !== OUTSIDE && all > most + 1e-9 ? most / all : 1;
    if (keep < 1) brim.add(who);
    // 같은 묶음 안에서는 다른 유형처럼 점수의 제곱대로 나눈다
    mine.forEach((x) => x.same.forEach((r) => (got[r.at][who] = (keep * r.points ** 2) / x.points)));
  }
  return rows.map(({ at, share }) => {
    const near = { mates: [...mates[at]], ...(mates[at].size ? { by: named.has(at) ? ("name" as const) : ("small" as const) } : {}) };
    const merged = sum(Object.values(got[at]));
    if (!merged) return { merged, ...near };
    const paid = Object.fromEntries(Object.keys(share).map((who) => [who, (got[at][who] ?? 0) / merged]));
    const full = Object.keys(share).filter((who) => share[who] > 0 && brim.has(who));
    return { merged, ...near, ...(Object.keys(share).some((who) => Math.abs(paid[who] - share[who]) > 1e-9) ? { paid } : {}), ...(full.length ? { monthFull: full } : {}) };
  });
}
