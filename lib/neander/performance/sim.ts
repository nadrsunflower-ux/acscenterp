// ============================================================
//  모의 계산 — 「이렇게 올리면 몇 점이 되나」 를 실제 계산식(engine)으로 돌려 본다
// ------------------------------------------------------------
//  여기에 따로 만든 식은 없다. 가상의 성과를 만들어 settle 에 그대로 넣는다.
// ============================================================
import { alreadyOfQty, fullOf, settle, sizeOfMoney, verdictOf } from "./engine";
import type { Flag, Opinion, PerfItem, Verdict } from "./model";
import { CRITERIA, type Criterion } from "./rules";

const MONTH = "2026-12";
const WHO = "a";
const RATINGS = Object.fromEntries(CRITERIA.map((c) => [c, 3])) as Record<Criterion, number>;

const verdict = (size: number, already: number): Verdict => ({
  biz: "smoat", type: "asset", size, sizeFrom: "judges", capped: false, ratings: RATINGS, quality: 0.6, stage: 0.6, stageKey: "live",
  grade: "A", already, alreadyFrom: already ? "qty" : "none", shares: { [WHO]: 100 }, other: 0, links: {}, solo: {}, spread: 1,
});
const item = (id: string, root: string, v: Verdict): PerfItem => ({
  id, no: 1, month: MONTH, title: id, summary: "", biz: v.biz, type: v.type, root, rootLabel: root, people: [{ id: WHO, did: "", claim: 100 }], other: 0,
  qty: [], evidence: [], entries: [], objections: [], confirms: {}, source: "self",
  months: { [MONTH]: { verdict: v, opinions: [], judgedAt: 1, judgementId: "", rounds: 1, rule: "", judgeCount: 1 } }, createdAt: 1, createdBy: WHO, updatedAt: 1,
});
const total = (items: PerfItem[], flags: Flag[] = []) =>
  Object.values(settle({ month: MONTH, execs: [WHO], items, links: [], doc: { flags, pools: { studio: 0, exp: 0, smoat: 0, edu: 0, etc: 0 } } }).items).reduce((n, s) => n + s.points, 0);

/**
 * 이미 before 개가 있던 것에 added 개씩 times 번 더해 저마다 올렸을 때의 합계.
 * 크기는 전체 수량의 제곱근을 따라간다(처음 16만 개 = 10점)
 */
export function growPoints(before: number, added: number, times = 1): number {
  return total(Array.from({ length: added > 0 ? times : 0 }, (_, k) => {
    const from = before + k * added;
    const to = from + added;
    return { ...item(`더한 것${k}`, "문제은행", verdict(10 * Math.sqrt(to / 160_000), alreadyOfQty(from, to))), qty: [{ label: "문항", before: from, after: to, unit: "개" }] };
  }));
}

/** 만드는 데 worth 원쯤 드는 일을 parts 번에 나눠 올렸을 때의 합계 */
export function splitPoints(worth: number, parts: number, how: "same" | "renamed" | "audited"): number {
  const size = sizeOfMoney(worth / parts);
  const items = Array.from({ length: parts }, (_, i) => item(`조각${i}`, how === "same" ? "한계약" : `이름${i}`, verdict(size, 0)));
  const flag: Flag = { id: "f", kind: "split", itemIds: items.map((i) => i.id), cut: 0, reason: "", at: 1 };
  return total(items, how === "audited" ? [flag] : []);
}

/** 매출 한 건의 점수 — 계약이 장부에 있을 때와, 말로만 적었을 때(제안서 한 벌을 보낸 일로 놓는다) */
export function claimPoints(net: number, signed: boolean): number {
  const o: Opinion = {
    judge: "", biz: "smoat", type: "sales", stage: "won", deliver: 0, paid: 0, stage0: "none", deliver0: 0, paid0: 0,
    already: 0, size: 2, keep: 100, ratings: RATINGS, grade: signed ? "A" : "C", shares: { [WHO]: 100 }, other: 0, links: {},
  };
  const who = { biz: o.biz, type: o.type, people: [{ id: WHO, did: "", claim: 100 }], other: 0 };
  return fullOf(verdictOf(who, [o, { ...o, judge: "b" }, { ...o, judge: "c" }], { amount: net, ...(signed ? { signed: true } : {}) }, []));
}
