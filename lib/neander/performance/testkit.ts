// ============================================================
//  성과 관리 계산 시험의 도우미 — 판단 한 벌과 성과 한 건을 짧게 만든다
//  (시험에서만 쓴다. 나오는 사람과 회사는 모두 지어낸 것이다)
// ============================================================
import assert from "node:assert/strict";
import { settle, verdictOf, type EngineInput } from "./engine";
import type { CarriedItem, Facts, Flag, Opinion, PerfItem, PerfLink } from "./model";
import { BIZ, CRITERIA, POOL_WON, type Biz, type PerfType } from "./rules";

export const M = "2026-12";
export const EXECS = ["a", "b", "c", "d"];
export const POOLS = Object.fromEntries(BIZ.map((b) => [b, POOL_WON])) as Record<Biz, number>;
export const rate = (n: number) => Object.fromEntries(CRITERIA.map((c) => [c, n])) as Opinion["ratings"];

export const say = (o: Partial<Opinion> = {}): Opinion => ({
  judge: "j1", biz: "smoat", type: "asset", stage: "used", deliver: 0, paid: 0, stage0: "none", deliver0: 0, paid0: 0,
  already: 0, size: 5, keep: 80, ratings: rate(4), grade: "A", shares: { a: 100 }, other: 0, links: {}, ...o,
});
let seq = 0;
export function make(p: Partial<PerfItem> & { say?: Partial<Opinion>; facts?: Facts; who?: Record<string, number> } = {}): PerfItem {
  const id = p.id ?? `i${String(++seq).padStart(3, "0")}`;
  const who = p.who ?? { a: 100 };
  const people = Object.entries(who).map(([k, claim]) => ({ id: k, did: "만들었다", claim }));
  const base = { biz: p.biz ?? p.say?.biz ?? ("smoat" as Biz), type: p.type ?? p.say?.type ?? ("asset" as const), people, other: p.other ?? 0 };
  const links = Object.keys(p.say?.links ?? {});
  const op = say({ ...p.say, biz: base.biz, type: base.type, shares: who });
  const verdict = verdictOf(base, [op], p.facts ?? {}, links);
  const { say: _s, facts: _f, who: _w, ...rest } = p;
  return {
    id, no: seq, month: M, title: id, summary: "", root: id, rootLabel: id, qty: [], evidence: [], entries: [], objections: [], confirms: {}, source: "self",
    createdAt: seq, createdBy: "", updatedAt: 0, ...base, months: { [M]: { verdict, opinions: [op], judgedAt: 0, judgementId: "", rounds: 1, rule: "v1", judgeCount: 1 } }, ...rest,
  };
}
export const run = (items: PerfItem[], more: Partial<EngineInput> = {}) => settle({ month: M, execs: EXECS, items, links: [], ...more });
export const pts = (items: PerfItem[], who: string, more: Partial<EngineInput> = {}) => run(items, more).people[who].points;
/** 시험에 쓰는 난수 — 같은 씨앗이면 같은 순서이고, 수십억 번 동안 되풀이되지 않는다 */
export const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≉ ${b}`);
export const flag = (kind: Flag["kind"], itemIds: string[], cut = 0): Flag => ({ id: kind + itemIds.join(), kind, itemIds, cut, reason: "", at: 0 });
export const link = (from: string, to: string, n = 0): PerfLink => ({ id: `${from}>${to}`, from, to, how: "", createdAt: n, createdBy: "" });

/** 여러 달에 걸친 일 하나 — on 은 몇째 달에 어디까지 왔나 */
export interface Job {
  id: string;
  type: PerfType;
  who?: Record<string, number>;
  root?: string;
  amount?: number;
  /** 이어 둔 장부의 계약 */
  book?: string;
  monthly?: boolean;
  on: Record<number, Partial<Opinion> & { amount?: number }>;
}
/** 12월부터 차례로 돌린다. 서버처럼 지난달에 센 단계와 그동안 받은 요금을 사실로 넣는다 */
export function play(jobs: Job[], flags: Record<number, Flag[]> = {}) {
  const made = new Map<string, PerfItem>();
  const fees: Record<string, number> = {};
  let carry: Record<string, CarriedItem> = {};
  const months = Array.from({ length: 1 + Math.max(...jobs.flatMap((j) => Object.keys(j.on).map(Number))) }, (_, n) => {
    const month = n ? `2027-${String(n).padStart(2, "0")}` : M;
    jobs.filter((j) => j.on[n]).forEach((j) => {
      const { amount = j.amount, ...o } = j.on[n];
      const last = Object.keys(j.on).map(Number).filter((k) => k < n).sort((a, b) => b - a)[0];
      const was = last === undefined || j.monthly ? undefined : { ...j.on[last] };
      if (j.monthly) fees[j.id] = (fees[j.id] ?? 0) + amount!;
      const i = make({
        id: j.id, root: j.root ?? "고객", biz: "studio", type: j.type, who: j.who ?? { a: 100 }, ...(amount || j.book ? { money: { amount: amount ?? 0, ...(j.book ? { projectId: j.book } : {}) } } : {}),
        say: { keep: 100, ...o, ...(was ? { stage0: was.stage, deliver0: was.deliver ?? 0, paid0: was.paid ?? 0, already: amount ? 0 : 100 } : {}) },
        facts: {
          ...(amount ? { amount } : {}), ...(j.type === "sales" && j.book ? { signed: true, paidPct: o.paid ?? 0 } : {}), ...(j.monthly ? { monthly: true, fees: fees[j.id] } : {}),
          ...(carry[j.id]?.stage ? { prev: { type: carry[j.id].type, stage: carry[j.id].stage } } : {}),
        },
      });
      const old = made.get(j.id);
      made.set(j.id, { ...i, month: old?.month ?? month, months: { ...old?.months, [month]: i.months[M] } });
    });
    const s = settle({ month, execs: EXECS, items: [...made.values()], links: [], carry, doc: { pools: POOLS, flags: flags[n] ?? [] } });
    carry = s.carry;
    return s;
  });
  const total = (s: (typeof months)[number]) => EXECS.reduce((n, e) => n + s.people[e].points, 0);
  return { months, sums: months.map(total), sum: months.reduce((n, s) => n + total(s), 0), of: (id: string, n: number) => months[n].items[id].points };
}
