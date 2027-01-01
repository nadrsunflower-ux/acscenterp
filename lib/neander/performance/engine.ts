// ============================================================
//  성과 관리 — 점수와 금액 계산 (고정식 · 순수 함수)
// ------------------------------------------------------------
//  AI 는 여기에 끼어들 수 없다. 심사 셋의 판단(Opinion)과 ERP 장부의 사실(Facts)을 받아
//  같은 입력이면 언제나 같은 점수를 낸다.
//
//    ① 판단 합치기  verdictOf   셋의 가운데 값 (둘만 답했으면 점수가 낮은 쪽의 답)
//    ② 성과 점수    크기 × 품질 × 단계 × 근거
//    ③ 이번 달 몫   이번 달 전에 있던 것을 뺀다 (돈으로 재는 것은 지난달까지 인정한 점수를)
//    ④ 묶음         같은 계약 · 같은 산출물은 한 번에 잰다 — 쪼개 올려도 한 번에 올린 값과 같다 (bundle.ts · 누구 몫인지는 share.ts)
//    ⑤ 감사         깎거나 겹친 것을 뺄 수만 있다 (사람의 조정은 네 사람이 모두 찬성했을 때만)
//    ⑥ 이어진 일    결과가 난 성과의 점수를 도운 일로 옮긴다 (합계는 그대로)
//    ⑦ 금액         항목마다 50만 원을 점수 비율대로, 100원 단위까지 빈틈없이 (모인 점수가 적으면 그만큼만)
// ============================================================
import {
  AUDIT_MAX_CUT, BIZ, CRITERIA, FULL_POINTS, GRADES, GRADE_FACTOR, LINK_CAP, LINK_SHARE, MONEY_BASE, MONEY_MAX, MONEY_MIN,
  NO_AMOUNT_CAP, NO_MONEY_CAP, PAY_UNIT, POOL_WON, SALES_PARTS, SIZE_POINTS, TYPE_RULE, capOf,
  type Biz, type Criterion, type PerfType,
} from "./rules";
import { bundle, dealOf, isFresh, type Measured } from "./bundle";
import type { CarriedItem, Facts, Flag, MonthDoc, Opinion, PerfItem, PerfLink, Ruling, Verdict } from "./model";
import { gathered } from "./run";
import { otherOf, scaleTo, sharesOf } from "./share";

export { gathered, otherOf, sharesOf };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

/** 가운데 값 — 둘뿐이면 낮은 쪽 (엄격하게) */
export function middle(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
}
/**
 * 「이번 달 전」 을 적은 값의 가운데 — 클수록 이번 달 몫이 작으니 둘뿐이면 큰 쪽이 엄격하다.
 * 한쪽만 0 이면 서로 다른 것을 잰 것이라(전체 / 새로 만든 것만) 크기처럼 작은 쪽을 따른다.
 */
export const middlePast = (values: number[]) => (values.length === 2 && Math.min(...values) > 0 ? Math.max(...values) : middle(values));
/** 가장 많이 나온 값. 갈리면 fallback, fallback 도 나온 적 없으면 첫 값 */
export function majority<T>(values: T[], fallback: T): T {
  const n = new Map<T, number>();
  values.forEach((v) => n.set(v, (n.get(v) ?? 0) + 1));
  const top = Math.max(0, ...n.values());
  const best = [...n.keys()].filter((k) => n.get(k) === top);
  return best.length === 1 ? best[0] : best.includes(fallback) || !best.length ? fallback : best[0];
}

// ---- 크기 · 단계 -------------------------------------------------
/** 남는 돈 → 크기. 300만 원이 3점, 네 배가 되어야 두 배 */
export const sizeOfMoney = (netWon: number) => clamp(3 * Math.sqrt(Math.max(0, netWon) / MONEY_BASE), MONEY_MIN, MONEY_MAX);
export const sizeOfStep = (step: number) => SIZE_POINTS[clamp(Math.round(step), 0, SIZE_POINTS.length - 1)];

/** 단계를 0~1 로. 매출은 계약 50 + 수행 30 + 입금 20 의 합이다 */
export function stageRatio(type: PerfType, key: string, deliver = 0, paid = 0): number {
  if (key === "none") return 0;
  if (type === "sales") {
    if (key !== "won") return 0;
    return (SALES_PARTS.deal + (SALES_PARTS.deliver * clamp(deliver, 0, 100)) / 100 + (SALES_PARTS.paid * clamp(paid, 0, 100)) / 100) / 100;
  }
  const stages = TYPE_RULE[type].stages;
  return (stages.find((s) => s.key === key) ?? stages[0]).pct / 100;
}

/** 수량으로 본 「이미 있던 몫」 — 지금 있는 것 가운데 이번 달 전에 있던 비율 (16만에 1,000 을 더하면 0.6% 만 새것) */
export const alreadyOfQty = (before: number, after: number) => (after > 0 ? clamp(before, 0, after) / after : 0);

export const qualityOf = (type: PerfType, ratings: Record<Criterion, number>) =>
  CRITERIA.reduce((n, c) => n + (clamp(ratings[c], 1, 5) / 5) * TYPE_RULE[type].weights[c], 0) / 100;

/** 판단 한 벌 → 점수의 조각들 */
function gauge(o: Opinion, type: PerfType, facts: Facts) {
  const rule = TYPE_RULE[type];
  const key = rule.stages.some((s) => s.key === o.stage) ? o.stage : rule.stages[0].key;
  // 장부가 「완료」 면 심사가 무엇이라 했든 다 끝낸 것이다
  const deliver = facts.done ? 100 : clamp(o.deliver, 0, 100);
  const paid = clamp(facts.paidPct ?? o.paid, 0, 100);
  // 매달 받는 구독은 이 달 요금만 재므로 지난달 것이 섞여 있지 않다
  const monthly = type === "sales" && !!facts.monthly;
  // 밀린 요금이 이 달 요금과 함께 들어왔으면 그 입금 몫도 여기서 센다 — 밀린 달에는 세지 못했다
  const late = monthly && key === "won" && !facts.tail ? clamp(facts.late ?? 0, 0, 12) : 0;
  const stage = type === "sales" && facts.tail ? SALES_PARTS.paid / 100 : stageRatio(type, key, deliver, paid) + (late * SALES_PARTS.paid) / 100;

  const amount = facts.amount ?? 0;
  const book = facts.keepRate === undefined ? Infinity : facts.keepRate * 100;
  const keep = clamp(facts.keepFinal && Number.isFinite(book) ? book : Math.min(book, o.keep), 0, 100);
  const byMoney = rule.money && amount > 0;
  const net = byMoney ? (amount * keep) / 100 : undefined;
  // 이 달에 받을 요금이 없는 구독과, 이 달에 적은 것이 없는 운영도 셀 것이 없다
  const none = rule.money ? facts.monthly : facts.idle && type === "ops";
  const raw = byMoney ? sizeOfMoney(net!) : none ? 0 : sizeOfStep(o.size);
  // 장부에 계약이 없고 남이 확인할 수 있는 문서도 없는 금액 — 「곧 10억」 이라고 적는 것만으로 커지지 않게.
  // 우리가 적은 메모나 말로 받은 약속은 상대 쪽 문서(계약서 · 선정 통지 · 입금)가 있어야 그 금액으로 잰다
  const proven = facts.signed ?? (key !== "found" && o.grade === "A");
  const cap = !rule.money ? capOf(type, stage) : !byMoney ? NO_AMOUNT_CAP : proven ? Infinity : NO_MONEY_CAP;
  const size = Math.min(raw, cap);

  // 이번 달 전에 이미 있던 몫
  const q = facts.qty?.[0];
  let already = 0;
  let alreadyFrom: Verdict["alreadyFrom"] = "none";
  let held = stage;
  if (type !== "ops" && stage > 0 && !monthly) {
    const told = stageRatio(type, o.stage0, o.deliver0, o.paid0);
    const before = facts.prev?.type === type ? facts.prev.stage : told;
    held = Math.max(stage, before);
    // 계약 · 자금은 단계가 곧 값이라 와 있던 단계를 통째로 뺀다
    const byStage = type === "sales" || type === "fund";
    // 맨 위 수량이 일의 양을 나타낸다고 심사가 볼 때만 수로 잰다 — 화면을 새로 짠 일을 「화면 12개 → 13개」 로 재지 않게.
    // 이번 달에 늘지 않은 수는 이번 달 일을 말해 주지 못한다. 관계는 이번 달에 준 도움만 재므로 전부터 있던 수로 또 빼지 않는다
    const byQty = !byStage && type !== "trust" && o.counted !== false && !!q && q.before > 0 && q.after > q.before;
    // 앞뒤가 어긋난 답은 점수가 낮은 쪽으로 읽는다 — 있던 단계만 적고 몫을 비웠으면 모두 있던 것이다
    const share = clamp(o.already, 0, 100) / 100 || (told > 0 ? 1 : 0);
    const part = byStage ? 1 : byQty ? alreadyOfQty(q!.before, q!.after) : share;
    // 있던 몫이 있다면 그때도 어떤 단계였다 — 단계를 못 읽었으면 지금과 같다고 본다
    const was = before > 0 || byStage ? before : part > 0 ? stage : 0;
    already = clamp(part * Math.min(1, was / stage), 0, 1);
    if (already > 0) alreadyFrom = byQty ? "qty" : byStage ? "stage" : "judges";
  }
  // 이의만 달려 다시 심사한 지난달 성과 — 이 달에 한 일이 적혀 있지 않으면 새로 셀 것이 없다
  if (facts.idle && !rule.money) [already, alreadyFrom] = [1, "idle"];
  const quality = qualityOf(type, o.ratings);
  const full = size * quality * stage * GRADE_FACTOR[o.grade];
  const added = !!facts.prev && !rule.money && type !== "ops" && already === 0;
  return { key, deliver, paid, stage, size, capped: raw > cap, net, keep, byMoney, already, alreadyFrom, added, quality, full, monthly, late, held };
}

/**
 * 계약 전이면 매출이 아니라 기회 발굴이다 — 심사가 매출이라 해도 장부가 계약 전이라 하거나, 장부에 없고 말뿐이면(C · D) 그렇게 잰다.
 * 그래서 아직 확정되지 않은 금액은 크기에 들어오지 못하고, 같은 협의가 이름표에 따라 다른 점수를 받지 않는다.
 */
function grounded(o: Opinion, facts: Facts): Opinion {
  const open = facts.signed === false || (facts.signed === undefined && (o.grade === "C" || o.grade === "D"));
  if (o.type === "sales" && open) return { ...o, type: "scout", stage: "sent", stage0: "none", deliver: 0, paid: 0, deliver0: 0, paid0: 0 };
  return o.type === "scout" && o.stage === "won" && facts.signed === false ? { ...o, stage: "sent" } : o;
}

/**
 * 심사 셋의 판단을 하나로 — 갈래는 많은 쪽, 숫자는 가운데 값.
 * 둘만 답했으면 칸마다 낮은 쪽을 고르지 않는다(그러면 두 심사 누구보다도 낮은 점수가 나온다).
 * 혼자 계산한 점수가 낮은 쪽의 답을 통째로 쓰고, 누구에게 얼마를 나눌지만 둘의 평균으로 한다.
 */
export function verdictOf(item: Pick<PerfItem, "biz" | "type" | "people">, voices: Opinion[], facts: Facts, linkIds: string[]): Verdict {
  if (!voices.length) throw new Error("심사 결과가 없습니다.");
  const opinions = voices.map((o) => grounded(o, facts));
  const alone = (o: Opinion) => {
    const g = gauge(o, o.type, facts);
    return g.full * (1 - g.already);
  };
  const strict = opinions.length === 2 ? [...opinions].sort((a, b) => alone(a) - alone(b))[0] : undefined;
  const type = strict?.type ?? majority(opinions.map((o) => o.type), item.type);
  const biz = majority(opinions.map((o) => o.biz), item.biz);
  const same = opinions.filter((o) => o.type === type);
  const staged = same.length ? same : opinions;
  const mid = (f: (o: Opinion) => number, from = opinions) => middle(from.map(f));
  const past = (f: (o: Opinion) => number, from = opinions) => middlePast(from.map(f));
  const stageKeyAt = (pick: (v: number[]) => number, f: (o: Opinion) => string, d: (o: Opinion) => number, p: (o: Opinion) => number) => {
    const rows = staged.map((o) => ({ key: f(o), r: stageRatio(type, f(o), d(o), p(o)) }));
    const at = pick(rows.map((x) => x.r));
    return rows.find((x) => x.r === at)!.key;
  };
  const merged: Opinion = {
    judge: "가운데 값", biz, type,
    stage: stageKeyAt(middle, (o) => o.stage, (o) => o.deliver, (o) => o.paid),
    deliver: mid((o) => o.deliver, staged),
    paid: mid((o) => o.paid, staged),
    stage0: stageKeyAt(middlePast, (o) => o.stage0, (o) => o.deliver0, (o) => o.paid0),
    deliver0: past((o) => o.deliver0, staged),
    paid0: past((o) => o.paid0, staged),
    already: past((o) => o.already),
    counted: majority(opinions.map((o) => o.counted !== false), true),
    size: mid((o) => o.size),
    keep: mid((o) => o.keep),
    ratings: Object.fromEntries(CRITERIA.map((c) => [c, mid((o) => o.ratings[c])])) as Record<Criterion, number>,
    // 등급은 A 가 0 이라 큰 쪽이 나쁘다 — 둘뿐이면 나쁜 쪽
    grade: GRADES[-middle(opinions.map((o) => -GRADES.indexOf(o.grade)))] ?? "C",
    shares: {}, other: mid((o) => o.other), links: {},
  };
  const g = gauge(strict ?? merged, type, facts);
  const seen = strict ?? merged;

  const ids = item.people.map((p) => p.id);
  const fair = (f: (o: Opinion) => number) => (strict ? opinions.reduce((n, o) => n + f(o), 0) / opinions.length : mid(f));
  const other = clamp(fair((o) => o.other), 0, 100);
  const shares = scaleTo(Object.fromEntries(ids.map((id) => [id, fair((o) => Math.max(0, o.shares[id] ?? 0))])), 100 - other);
  const solo = Object.fromEntries(opinions.map((o) => [o.judge, alone(o)]));
  const values = Object.values(solo);
  const low = Math.min(...values);
  return {
    biz, type, size: g.size, sizeFrom: g.byMoney ? "money" : "judges", capped: g.capped,
    netWon: g.net, keepPct: g.byMoney ? g.keep : undefined,
    ratings: seen.ratings, quality: g.quality, stage: g.stage, stageKey: g.key,
    ...(type === "sales" && g.key === "won" ? { deliver: g.deliver, paid: g.paid } : {}),
    ...(g.monthly ? { monthly: true, ...(facts.fees === undefined ? {} : { fees: facts.fees }) } : {}), ...(g.late ? { late: g.late } : {}),
    ...(g.held > g.stage ? { held: g.held } : {}),
    grade: seen.grade, already: g.already, alreadyFrom: g.alreadyFrom, ...(g.added ? { added: true } : {}), shares, other,
    links: Object.fromEntries(linkIds.map((id) => [id, middle(opinions.map((o) => clamp(Math.round(o.links[id] ?? 0), 0, 3)))])),
    solo, spread: low > 0 ? Math.max(...values) / low : values.some((v) => v > 0.2) ? 99 : 1,
  };
}

/** 지금 상태 전체의 점수 */
export const fullOf = (v: Pick<Verdict, "size" | "quality" | "stage" | "grade">) => v.size * v.quality * v.stage * GRADE_FACTOR[v.grade];

// ---- 한 달 계산 ---------------------------------------------------
export interface ItemScore extends Measured {
  id: string;
  biz: Biz;
  type: PerfType;
  full: number;
  /** 겹침으로 빠졌으면 남은 쪽 (지난달까지 센 성과일 수도 있다) */
  droppedFor?: string;
  cut: number;
  /** 네 사람이 모두 찬성한 조정 배수 (없으면 1) */
  ruled: number;
  /** 이번 달 점수 */
  points: number;
  given: number;
  received: number;
  /** 합의했거나 심사가 본 몫 (0~1). 운영 한 달 천장에 걸리면 실제로는 paid 대로 나눠 갖는다 */
  shares: Record<string, number>;
}
/** 점수 한 줄 — 합계는 모두 이 줄들의 합이다 */
export interface PointLine {
  who: string;
  biz: Biz;
  points: number;
  /** 몫을 나눈 성과 */
  item: string;
  /** 점수가 온 성과 — 이어진 일로 받은 것이면 item 과 다르다 */
  from: string;
}
export interface Flow {
  link: string;
  from: string;
  to: string;
  biz: Biz;
  points: number;
}
export interface BizResult {
  /** 걸린 돈 */
  pool: number;
  /** 그 가운데 이번 달에 나누는 돈 — 모인 점수가 적으면 pool 보다 작다 */
  open: number;
  total: number;
  points: Record<string, number>;
  share: Record<string, number>;
  won: Record<string, number>;
}
/** 이 사업에서 점수 points 가 받는 돈 */
export const wonOf = (r: Pick<BizResult, "total" | "open">, points: number) => (r.total > 0 ? (points / r.total) * r.open : 0);
export interface Settlement {
  month: string;
  items: Record<string, ItemScore>;
  lines: PointLine[];
  flows: Flow[];
  biz: Record<Biz, BizResult>;
  people: Record<string, { won: number; points: number; byBiz: Record<Biz, number> }>;
  /** 이 달이 끝났을 때 다음 달로 넘길 값 */
  carry: Record<string, CarriedItem>;
}
export interface EngineInput {
  month: string;
  execs: string[];
  items: PerfItem[];
  links: PerfLink[];
  doc?: Pick<MonthDoc, "flags" | "pools">;
  /** 지난달까지 인정한 것 */
  carry?: Record<string, CarriedItem>;
}

/** 이 달까지의 가장 최근 판단 */
export function verdictAt(item: PerfItem, month: string): Verdict | undefined {
  const last = Object.keys(item.months).filter((m) => m <= month).sort().pop();
  return last ? item.months[last].verdict : undefined;
}

/** 네 사람이 모두 찬성한 조정 — 가장 나중 것. 이 달에 새로 심사하지 않았으면 마지막으로 심사한 달의 조정이 이어진다 */
export function rulingOf(i: Pick<PerfItem, "rulings" | "months">, month: string, execs: string[]): Ruling | undefined {
  const own = (i.rulings ?? []).filter((r) => r.month === month && execs.every((e) => !!r.approvals[e])).sort((a, b) => b.at - a.at)[0];
  const state = i.months[month];
  if (own || (state && !state.from)) return own;
  const last = state?.from ?? Object.keys(i.months).filter((m) => m < month).sort().pop();
  return last && last < month ? rulingOf(i, last, execs) : undefined;
}

export function settle({ month, execs, items, links, doc, carry = {} }: EngineInput): Settlement {
  const all = items.filter((i) => !i.void);
  // 네 사람이 0배로 정한 것은 뺀 것과 똑같이 본다 — 함께 재는 묶음에도, 겹침에도, 이어진 일에도 없는 것으로
  const off = all.filter((i) => rulingOf(i, month, execs)?.factor === 0);
  const live = all.filter((i) => !off.includes(i));
  const active = live.filter((i) => i.months[month]);
  const flags = doc?.flags ?? [];
  const full = new Map(active.map((i) => [i.id, fullOf(i.months[month].verdict)]));

  // ⑤-1 감사가 「겹침」 이라 한 것 — 하나만 남긴다. 지난달까지 센 것이 섞여 있으면 그것이 남고, 모두 처음이면 이번 달에 새로 한 점수가 큰 것이 남는다
  const dropped = new Map<string, string>();
  const fresh = (id: string) => full.get(id)! * (1 - active.find((i) => i.id === id)!.months[month].verdict.already);
  for (const ids of gathered(flags.filter((f) => f.kind === "duplicate").map((f) => f.itemIds.filter((id) => full.has(id) || !!carry[id]?.root)))) {
    const now = ids.filter((id) => full.has(id)).sort((a, b) => fresh(b) - fresh(a) || full.get(b)! - full.get(a)! || a.localeCompare(b));
    const known = ids.filter((id) => !!carry[id]?.root).sort();
    const keep = now.find((id) => known.includes(id)) ?? known[0] ?? now[0];
    now.filter((id) => id !== keep).forEach((id) => dropped.set(id, keep));
  }

  // ③④ 같은 계약 · 같은 산출물은 한 번에 재고, 이번 달 전에 있던 것을 뺀다
  const counted = active.filter((i) => !dropped.has(i.id));
  // 겹쳐서 뺀 것과 묶으라고 한 것은 남은 쪽과 묶는다 — 같은 일이라 어느 번호로 적었든 뜻이 같다
  const told = flags.map((f) => (f.kind === "split" ? { ...f, itemIds: [...new Set(f.itemIds.map((id) => dropped.get(id) ?? id))] } : f));
  const measured = bundle(counted.map((item) => ({ item, v: item.months[month].verdict, full: full.get(item.id)!, known: Object.keys(item.months).some((m) => m < month) })), told, carry, new Set(active.map((i) => i.id)));
  const scores: Record<string, ItemScore> = {};
  counted.forEach((i) => {
    const v = i.months[month].verdict;
    const m = measured.rows.get(i.id)!;
    const cut = Math.min(AUDIT_MAX_CUT, flags.filter((f) => f.cut > 0 && f.itemIds.includes(i.id)).reduce((n, f) => n + f.cut, 0));
    const ruled = rulingOf(i, month, execs)?.factor ?? 1;
    scores[i.id] = { id: i.id, biz: v.biz, type: v.type, full: full.get(i.id)!, ...m, cut, ruled, points: m.merged * (1 - cut) * ruled, given: 0, received: 0, shares: sharesOf(i, v) };
  });
  active.filter((i) => dropped.has(i.id)).forEach((i) => {
    const v = i.months[month].verdict;
    scores[i.id] = { id: i.id, biz: v.biz, type: v.type, full: full.get(i.id)!, before: 0, merged: 0, mates: [], droppedFor: dropped.get(i.id), cut: 0, ruled: 1, points: 0, given: 0, received: 0, shares: sharesOf(i, v) };
  });
  // 0배 줄 — 화면에는 혼자 잰 점수를 두고 0을 곱해 보여 준다
  off.filter((i) => i.months[month]).forEach((i) => {
    const v = i.months[month].verdict;
    scores[i.id] = { id: i.id, biz: v.biz, type: v.type, full: fullOf(v), before: fullOf(v) * v.already, merged: fullOf(v) * (1 - v.already), mates: [], cut: 0, ruled: 0, points: 0, given: 0, received: 0, shares: sharesOf(i, v) };
  });

  const { lines, flows } = passAlong(live, links, scores, month);
  const biz = Object.fromEntries(BIZ.map((b) => [b, shareOut(lines.filter((l) => l.biz === b), execs, doc?.pools?.[b] ?? POOL_WON)])) as Record<Biz, BizResult>;
  const people = Object.fromEntries(execs.map((id) => {
    const byBiz = Object.fromEntries(BIZ.map((b) => [b, biz[b].won[id]])) as Record<Biz, number>;
    return [id, { byBiz, won: BIZ.reduce((n, b) => n + byBiz[b], 0), points: BIZ.reduce((n, b) => n + biz[b].points[id], 0) }];
  }));
  const next: Record<string, CarriedItem> = { ...carry };
  [...active, ...off.filter((i) => i.months[month])].forEach((i) => {
    const v = i.months[month].verdict;
    const old = carry[i.id];
    if (isFresh(v)) {
      // 구독은 달마다 새로 재므로 센 요금만 넘긴다. 이름이 비어 있어 남의 바닥에 깔리지 않는다
      if (v.fees !== undefined) next[i.id] = { ...(old ?? { root: "", type: v.type, full: 0, stage: 0 }), fees: v.fees };
      return;
    }
    const whole = fullOf(v);
    // 겹쳐서 뺀 것과 0배로 뺀 것은 앞 달까지 센 것만 남의 바닥에 깔린다. 이 달에 처음 올린 것이면 이름이 비어 어디에도 깔리지 않는다.
    // 이 달 값은 그 성과 자신만 본다 — 다음 달에 되살아나도 뺀 몫을 다시 세지 않게
    const out = dropped.has(i.id) || off.includes(i);
    const deal = out ? old?.deal : dealOf(i, v);
    // 계약 값이 줄거나 계약이 깨져도, 앞서 센 것을 넘어선 만큼만 다시 세도록 가장 컸던 점수를 넘긴다
    const money = Math.max(old?.money ?? 0, TYPE_RULE[v.type].money ? whole : 0);
    next[i.id] = {
      root: out ? old?.root ?? "" : i.root, type: v.type, full: TYPE_RULE[v.type].money ? money : builtOf(v, whole, old), stage: v.held ?? v.stage,
      ...(out && old ? { base: old.base ?? { type: old.type, full: old.full, stage: old.stage } } : {}),
      ...(money ? { money } : {}), ...(deal ? { deal } : {}), ...(v.paid !== undefined ? { paid: v.paid } : {}),
      ...(old?.open ? { open: old.open } : {}), ...(old?.spare ? { spare: old.spare } : {}), ...(old?.into ? { into: old.into } : {}), ...(old?.ahead ? { ahead: old.ahead } : {}),
    };
  });
  measured.notes.forEach((note, id) => next[id] && (next[id] = { ...next[id], ...note }));
  return { month, items: scores, lines, flows, biz, people, carry: next };
}

/** 지금까지 만든 것의 점수 — 이번 달에는 새 기능만 떼어 쟀거나 이의에만 답했어도, 그때까지 만든 것이 작아지지는 않는다 */
const builtOf = (v: Verdict, whole: number, old?: CarriedItem) =>
  !old?.full || TYPE_RULE[old.type].money ? whole : v.alreadyFrom === "idle" ? old.full : v.added ? Math.hypot(old.full, whole) : Math.max(old.full, whole);

/** 한 덩어리로 함께 잰 둘인가 — 계약에 합친 제안처럼 이미 한 점수 안에 들어 있다 */
export const isTogether = (scores: Record<string, Pick<ItemScore, "mates" | "over">>, a: string, b: string) =>
  [[a, b], [b, a]].some(([x, y]) => !!scores[x] && (scores[x].mates.includes(y) || !!scores[x].over?.includes(y)));
/** 감사가 「쪼개 올림」으로 짚었지만 쓰지 않은 것 — 묶어도 합계가 줄지 않았다. 짚은 것끼리 다른 까닭으로 이미 함께 쟀으면 그 까닭을 적으므로 여기에 넣지 않는다 */
export const isIdle = (scores: Settlement["items"], { kind, itemIds }: Pick<Flag, "kind" | "itemIds">) =>
  kind === "split" && itemIds.some((a) => scores[a]) && itemIds.every((a) => !scores[a]?.tied && !scores[a]?.droppedFor && scores[a]?.ruled !== 0 && itemIds.every((b) => a === b || !isTogether(scores, a, b)));

/** ⑥ 이어진 일 — 결과가 난 성과에서 도운 일로 점수를 옮긴다. 새 점수는 생기지 않고, 이미 함께 잰 것끼리는 옮기지 않는다 */
function passAlong(items: PerfItem[], links: PerfLink[], scores: Record<string, ItemScore>, month: string) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const at = new Map(items.map((i) => [i.id, verdictAt(i, month)]));
  const shareOf = (l: PerfLink) => LINK_SHARE[at.get(l.to!)?.links[l.id] ?? 0] ?? 0;
  // 고리가 생기는 연결은 나중에 단 것부터 버린다. 어차피 점수를 옮기지 않는 것(확인 안 됨 · 함께 잰 것 · 겹쳐서 뺀 것)은 먼저 버려,
  // 거꾸로 이은 진짜 도움을 고리로 막지 않게 한다
  const helps = new Map<string, string[]>();
  const reaches = (from: string, to: string): boolean => from === to || (helps.get(from) ?? []).some((n) => reaches(n, to));
  const usable = [...links].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).filter((l) => {
    if (!l.to || !byId.has(l.to) || !at.get(l.from) || !shareOf(l) || scores[l.from]?.droppedFor || isTogether(scores, l.from, l.to) || reaches(l.to, l.from)) return false;
    helps.set(l.from, [...(helps.get(l.from) ?? []), l.to]);
    return true;
  });
  const pots = new Map<string, Map<string, number>>();
  const potOf = (id: string) => pots.get(id) ?? pots.set(id, new Map()).get(id)!;
  Object.values(scores).forEach((s) => s.points > 0 && potOf(s.id).set(s.id, s.points));

  const lines: PointLine[] = [];
  const flows: Flow[] = [];
  const done = new Set<string>();
  const visit = (id: string) => {
    if (done.has(id)) return;
    done.add(id);
    (helps.get(id) ?? []).forEach(visit); // 도운 결과를 먼저 센다
    const item = byId.get(id)!;
    const v = at.get(id);
    const pot = pots.get(id);
    if (!v || !pot) return;
    const mine = scores[id];
    const near = usable.filter((l) => l.to === id).map((l) => ({ l, share: shareOf(l) }));
    // 같은 두 성과를 여러 번 이었으면 가장 센 것 하나만 센다
    const incoming = near.filter((x, n) => !near.some((y, k) => y.l.from === x.l.from && (y.share > x.share || (y.share === x.share && k < n))));
    const asked = incoming.reduce((n, x) => n + x.share, 0);
    const scale = asked > LINK_CAP ? LINK_CAP / asked : 1;
    for (const [from, points] of pot) {
      const outcome = scores[from];
      incoming.forEach(({ l, share }) => {
        const moved = points * share * scale;
        const to = potOf(l.from);
        to.set(from, (to.get(from) ?? 0) + moved);
        flows.push({ link: l.id, from: l.from, to: id, biz: outcome.biz, points: moved });
        if (mine) mine.given += moved;
        if (scores[l.from]) scores[l.from].received += moved;
      });
      const left = points * (1 - Math.min(LINK_CAP, asked));
      const shares = mine?.paid ?? mine?.shares ?? sharesOf(item, v);
      Object.entries(shares).forEach(([who, share]) => share > 0 && lines.push({ who, biz: outcome.biz, points: left * share, item: id, from }));
    }
  };
  items.forEach((i) => visit(i.id));
  return { lines, flows };
}

/**
 * ⑦ 점수 비율대로 돈 나누기 — 100원 단위, 남는 단위는 나머지가 큰 사람부터.
 * 모인 점수가 FULL_POINTS 보다 적으면 그 비율만큼만 연다. 그때까지는 남이 더 올려도 내 돈이 줄지 않는다.
 */
export function shareOut(lines: Pick<PointLine, "who" | "points">[], execs: string[], pool: number): BizResult {
  const points = Object.fromEntries(execs.map((id) => [id, 0])) as Record<string, number>;
  lines.forEach((l) => l.who in points && (points[l.who] += l.points));
  const total = execs.reduce((n, id) => n + points[id], 0);
  const share = Object.fromEntries(execs.map((id) => [id, total > 0 ? points[id] / total : 0]));
  const won = Object.fromEntries(execs.map((id) => [id, 0])) as Record<string, number>;
  const units = Math.floor((pool * Math.min(1, total / FULL_POINTS)) / PAY_UNIT + 1e-9);
  if (units > 0) {
    const rows = execs.map((id) => ({ id, exact: share[id] * units, base: Math.floor(share[id] * units + 1e-9) }));
    let left = units - rows.reduce((n, r) => n + r.base, 0);
    rows.sort((a, b) => b.exact - b.base - (a.exact - a.base) || b.exact - a.exact || a.id.localeCompare(b.id));
    rows.forEach((r) => (won[r.id] = (r.base + (left-- > 0 ? 1 : 0)) * PAY_UNIT));
  }
  return { pool, open: units * PAY_UNIT, total, points, share, won };
}
