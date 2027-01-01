import "server-only";

// ============================================================
//  장부 사실 — 계약 · 원가 · 입금은 사람이나 AI 의 말이 아니라 ERP 에서 읽는다
// ------------------------------------------------------------
//  성과에 ERP 프로젝트가 묶여 있으면 화면을 열 때마다 여기서 다시 읽는다. 그래서 입금이
//  장부에 찍히는 순간 다시 심사하지 않아도 점수가 바뀐다.
//
//  장부에는 「지금」 상태만 있고 언제 계약했고 언제 끝났는지는 날짜로 짐작해야 한다. 1월에 계약한 것이
//  아직 확정하지 않은 12월의 점수를 바꾸지 않도록, 보는 달의 말일까지를 기준으로 따로 가린다.
//  날짜가 비어 있으면 계약됨 · 완료로 처음 본 날을 따로 적어 두고 그것으로 가린다. 12월 31일에 완료로 바꾼 일이
//  1월 1일 0시에 12월에서 빠지지 않게.
// ============================================================
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import type { FinContractDoc } from "@/lib/neander/finance/docs";
import { PROJECT_STATUS_LABEL, installmentSplit, installmentStatus, projectSummary, type FinProjectDoc, type FinProjectInstallment } from "@/lib/neander/finance/project";
import { expenseAmount, refundAmount, type FinTransaction } from "@/lib/neander/finance/types";
import { wroteIn } from "../content";
import type { CarriedItem, Facts, PerfItem } from "../model";
import { isDocId } from "../tidy";
import { kstToday } from "./input";

export interface ProjectFact {
  id: string;
  code: string;
  name: string;
  client?: string;
  status: string;
  /** 이 달 말까지 계약됐나 — 장부의 날짜로 알 수 없으면 비운다 */
  signed?: boolean;
  /** 계약한 날을 알 수 없어 시작한 날로 짐작했나 */
  guessed?: true;
  /** 이 달 말까지 끝났나 — 알 수 없으면 비운다 */
  done?: boolean;
  /** 지금 계약된 상태인가 */
  live: boolean;
  /** 지금 「완료」 인가 — 원가가 다 적혔다고 본다 */
  settled: boolean;
  /** 공급가 (매출 차감 뒤) */
  supply: number;
  cost: number;
  /** 이 달 말까지 받은 비율 (0~100) */
  paidPct: number;
  start?: string;
  end?: string;
  /** 요금을 여러 번 나눠 받는 계약에서 이 달 몫 — 정기 계약이면 이것만 센다. tail 은 끝난 뒤 늦게 들어온 마지막 요금, late 는 이 달 요금을 다 받고도 더 들어온 밀린 요금(이 달 요금의 몇 배) */
  slice?: { supply: number; paidPct: number; tail?: true; late?: number };
  /** 끝나는 날 없이 매달 이어지는 계약 (ERP 상태 「정기」) */
  steady: boolean;
  /** 요금을 여러 번 나눠 받는 계약에서 이 달까지 받은 것 — slice 를 지난달까지 센 것에 맞춰 다시 낼 때 쓴다 */
  fees?: Fees;
}
const lastDay = (month: string) => `${month}-31`;
const kstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
const isLive = (status: FinProjectDoc["status"]) => status === "active" || status === "ongoing" || status === "done";

/** 장부에서 계약됨(live) · 완료(done)로 처음 본 날 — 장부에는 언제 바뀌었는지가 남지 않는다 */
export interface Seen {
  live?: string;
  done?: string;
}
/** 지금 장부를 보고 처음 본 날을 고친다 — 그대로면 undefined. day 는 장부가 마지막으로 바뀐 날이라, 그날에는 이미 지금 상태였다 */
export function seenAfter({ status }: Pick<FinProjectDoc, "status">, day: string, was: Seen = {}): Seen | undefined {
  const now: Seen = { ...(isLive(status) ? { live: was.live ?? day } : {}), ...(status === "done" ? { done: was.done ?? day } : {}) };
  return now.live === was.live && now.done === was.done ? undefined : now;
}

/** 언제 보는가 — today 는 시험에서만 넣는다. signedDate 는 계약서 문서에 적힌 날, seen 은 장부에서 처음 본 날 */
export interface AsOf {
  today?: string;
  signedDate?: string;
  seen?: Seen;
}
export function projectFact(p: FinProjectDoc, ledgerCost: number, month: string, { today = kstToday(), signedDate, seen }: AsOf = {}): ProjectFact {
  const until = lastDay(month);
  const late = (d?: string) => !!d && d > until;
  const running = today.slice(0, 7) <= month;
  // 달이 지난 뒤 들어온 돈은 그 달의 입금이 아니다. 들어온 날 없이 「받음」 만 눌렀으면 받기로 한 날로 가린다
  const after = (i: FinProjectInstallment) => late(i.paidDate) || (!running && !i.paidDate && late(i.dueDate));
  const cut: FinProjectDoc = {
    ...p,
    installments: (p.installments ?? []).map((i) => (after(i) ? { ...i, received: false, paidDate: undefined, dueDate: i.dueDate ?? i.paidDate } : i)),
    revenues: (p.revenues ?? []).map((r) => (late(r.receivedDate) ? { ...r, received: false, receivedDate: undefined } : r)),
  };
  const s = projectSummary(cut, [], until);
  const live = isLive(p.status);
  const settled = p.status === "done";
  const gotAt = [...(p.installments ?? []).map((i) => i.paidDate), ...(p.revenues ?? []).map((r) => r.receivedDate)].filter((d): d is string => !!d).sort()[0];
  const by = (d?: string) => !!d && d <= until;
  const over = p.endDate ?? p.deliveryDate;
  const fees = feesOf(cut, month);
  // 돈을 받았으면 계약된 것이다. 계약서에 적힌 날이 그다음이고, 없으면 장부에서 처음 본 날이나 시작한 날로 본다
  const signed = !live ? false : by(gotAt) || by(signedDate) ? true : signedDate ? false : running || by(seen?.live) ? true : undefined;
  const guessed = signed === undefined && by(p.startDate);
  return {
    id: p.id, code: p.code, name: p.name, client: p.client, status: PROJECT_STATUS_LABEL[p.status] ?? p.status, live, settled,
    signed: guessed || signed, ...(guessed ? { guessed } : {}),
    done: !settled ? false : running || by(over) ? true : over ? false : by(seen?.done) ? true : undefined,
    supply: Math.max(0, s.revenue), cost: Math.max(s.estimate, s.actual, ledgerCost),
    paidPct: s.revenueTotal > 0 ? Math.min(100, Math.round(((s.received - s.returned) / s.revenueTotal) * 100)) : 0,
    start: p.startDate, end: p.endDate, steady: p.status === "ongoing", ...(fees ? { fees, slice: sliceOf(fees) } : {}),
  };
}

const monthNo = (ymd: string) => Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7));
/** 시작한 날부터 끝나는 날까지 몇 달인가 */
const monthsOf = (start: string, end: string) => Math.max(1, Math.round((Date.parse(end) - Date.parse(start) + 86_400_000) / (30.44 * 86_400_000)));

/** 구독의 요금을 달마다 가른 것 (공급가) */
export interface Fees {
  /** 이 달에 받을 요금 — 계약이 끝나 받을 것이 없으면 0 */
  due: number;
  /** 이 달 말까지 받은 요금 가운데 이 달까지의 몫과, 지난달 말까지 받은 것 가운데 지난달까지의 몫 */
  total: number;
  before: number;
}
/**
 * 요금을 여러 번 나눠 받는 계약에서 이 달까지의 요금.
 *   · 어느 달 요금인지는 받기로 한 날로 정한다 (적혀 있지 않으면 받은 날)
 *   · 여섯 달 치를 한꺼번에 받으면 여섯 달로 나눈다. 한 회차가 몇 달 치인지는 회차 사이의 간격으로 안다
 *   · 받을 날이 하나도 적히지 않은 달은 한 달 평균으로 보고 받은 돈은 0 으로 둔다
 */
function feesOf(p: FinProjectDoc, month: string): Fees | undefined {
  const rows = p.installments ?? [];
  if (rows.length < 2) return undefined;
  const at = monthNo(month);
  const supplyOf = (i: FinProjectInstallment) => installmentSplit(i, p.vatMode ?? "excluded").supply;
  const dated = rows.flatMap((i) => (i.dueDate ?? i.paidDate ? [{ i, supply: supplyOf(i), from: monthNo((i.dueDate ?? i.paidDate)!) }] : []));
  const starts = [...new Set(dated.map((x) => x.from))].sort((a, b) => a - b);
  const gaps = starts.slice(1).map((s, k) => s - starts[k]);
  const whole = p.startDate && p.endDate ? monthsOf(p.startDate, p.endDate) : 0;
  /** 한 회차가 몇 달 치인가 */
  const span = gaps.length ? Math.min(...gaps) : Math.max(1, Math.round(whole / (starts.length + rows.length - dated.length)));
  // 끝나는 날 없이 완료한 계약은 마지막 회차까지로 본다
  const end = p.endDate ? monthNo(p.endDate) : p.status === "done" && starts.length ? starts[starts.length - 1] + span - 1 : Infinity;
  let [fee, total, before] = [0, 0, 0];
  dated.forEach((x) => {
    const n = Math.max(1, Math.min(span, end - x.from + 1));
    const each = x.supply / n;
    /** 그 달까지 지나간 달 수 */
    const gone = (m: number) => Math.min(n, Math.max(0, m - x.from + 1));
    if (gone(at) > gone(at - 1)) fee += each;
    if (installmentStatus(x.i, lastDay(month)) !== "paid") return;
    total += each * gone(at);
    if (!x.i.paidDate || monthNo(x.i.paidDate) < at) before += each * gone(at - 1);
  });
  return { due: fee || (end < at ? 0 : rows.reduce((n, i) => n + supplyOf(i), 0) / rows.length / span), total, before };
}
/**
 * 이 달 요금과 이 달에 셀 입금 — 지금까지 받은 것에서 지난달까지 센 것(counted)을 뺀다.
 * 늦게 들어온 요금은 들어온 달의 입금으로 세고, 그 달 요금까지 함께 들어왔으면 넘친 만큼을 late 에 적는다.
 */
function sliceOf({ due, total, before }: Fees, counted = before): NonNullable<ProjectFact["slice"]> {
  const paid = Math.max(0, total - counted);
  if (!due) return paid >= 1 ? { supply: Math.round(paid), paidPct: 100, tail: true } : { supply: 0, paidPct: 0 };
  const got = Math.round((paid / due) * 100);
  return { supply: Math.round(due), paidPct: Math.min(100, got), ...(got > 100 ? { late: (got - 100) / 100 } : {}) };
}
/**
 * 구독의 이 달 입금을 지난달까지 실제로 센 것에 맞춘 장부. 앞 달을 확정한 뒤에 앞 달 날짜로 적은 입금은
 * 받은 날로만 보면 어느 달에도 들지 못한다. 심사가 읽는 글과 계산이 모두 이것을 본다.
 */
export function afterCounted(projects: Map<string, ProjectFact>, items: Pick<PerfItem, "id" | "money" | "void">[], carry: Record<string, CarriedItem>): Map<string, ProjectFact> {
  const out = new Map(projects);
  items.forEach((i) => {
    const p = i.money?.projectId ? projects.get(i.money.projectId) : undefined;
    const counted = carry[i.id]?.fees;
    if (p?.fees && counted !== undefined && !i.void) out.set(p.id, { ...p, slice: sliceOf(p.fees, counted) });
  });
  return out;
}
/** 매달 이어지는 구독인가 — 한 번 구독으로 심사했으면 계약이 끝난 뒤에도 그대로 본다 */
export const monthlyOf = (item: Pick<PerfItem, "months">, p?: ProjectFact) =>
  p?.slice && (p.steady || Object.values(item.months).some((m) => m.verdict.monthly)) ? p.slice : undefined;

/** 이 달 말까지 계약됐나 · 끝났나 — 그 달에 심사할 때 장부가 그렇다고 했으면, 달이 지난 뒤에도 그대로 본다 */
export function standingOf(item: Pick<PerfItem, "months">, month: string, p: ProjectFact): Pick<Facts, "signed" | "done"> {
  const past = Object.entries(item.months).filter(([m]) => m <= month).map(([, s]) => s);
  const was = item.months[month];
  // 시작한 날이 지난 뒤에 심사했는데 그때도 계약 전이었으면, 그날은 계약한 날이 아니다
  const wrong = !!p.guessed && past.some((s) => s.signed === false && p.start! <= kstDay(s.judgedAt));
  return {
    signed: p.live ? (past.some((s) => s.signed) ? true : wrong ? was?.signed : p.signed ?? was?.signed) : false,
    done: p.settled ? (past.some((s) => s.done) ? true : p.done ?? was?.done) : false,
  };
}

export async function readProjects(db: Firestore, ids: string[], month: string): Promise<Map<string, ProjectFact>> {
  const uniq = [...new Set(ids)].filter(isDocId);
  if (!uniq.length) return new Map();
  const book = db.collection(NEANDER_COL.perfMeta).doc("books");
  const [snaps, told] = await Promise.all([db.getAll(...uniq.map((id) => db.collection(NEANDER_COL.finProjects).doc(id))), book.get()]);
  const found = snaps.filter((d) => d.exists);
  const docs = found.map((d) => ({ id: d.id, ...d.data() }) as FinProjectDoc);
  const seen = (told.data() ?? {}) as Record<string, Seen>;
  const fresh = found.flatMap((d, i): [string, Seen][] => {
    const now = seenAfter(docs[i], kstDay(d.updateTime!.toMillis()), seen[d.id]);
    return now ? [[d.id, now]] : [];
  });
  if (fresh.length) await book.set(Object.fromEntries(fresh.map(([id, s]) => [id, { live: s.live ?? FieldValue.delete(), done: s.done ?? FieldValue.delete() }])), { merge: true });
  const seenOf = (id: string) => fresh.find(([x]) => x === id)?.[1] ?? seen[id];
  const chunks = Array.from({ length: Math.ceil(uniq.length / 30) }, (_, i) => uniq.slice(i * 30, i * 30 + 30));
  const [costs, papers] = await Promise.all([
    Promise.all(docs.map(async (p) => {
      const rows = await db.collection(NEANDER_COL.finTransactions).where("projectCode", "==", p.code).get();
      return Math.max(0, rows.docs.map((d) => d.data() as FinTransaction).reduce((n, t) => n + expenseAmount(t) - refundAmount(t), 0));
    })),
    Promise.all(chunks.map((c) => db.collection(NEANDER_COL.finDocs).where("projectId", "in", c).get())),
  ]);
  const signedAt = new Map<string, string>();
  papers.flatMap((s) => s.docs.map((d) => d.data() as FinContractDoc)).forEach((d) => {
    if (d.kind !== "contract" || !d.signedDate || (d.status !== "signed" && d.status !== "done")) return;
    if (d.signedDate < (signedAt.get(d.projectId) ?? "9999")) signedAt.set(d.projectId, d.signedDate);
  });
  return new Map(docs.map((p, i) => [p.id, projectFact(p, costs[i], month, { signedDate: signedAt.get(p.id), seen: seenOf(p.id) })]));
}
/** 성과 하나의 사실 묶음 */
export function factsOf(item: PerfItem, projects: Map<string, ProjectFact>, carry: Record<string, CarriedItem>, month: string): Facts {
  const p = item.money?.projectId ? projects.get(item.money.projectId) : undefined;
  const last = carry[item.id];
  const monthly = monthlyOf(item, p);
  return {
    ...(p
      ? {
          amount: monthly?.supply ?? p.supply, ...standingOf(item, month, p), paidPct: monthly?.paidPct ?? p.paidPct,
          ...(monthly ? { monthly: true, ...(monthly.tail ? { tail: true } : {}), ...(monthly.late ? { late: monthly.late } : {}), ...(p.fees ? { fees: p.fees.total } : {}) } : {}),
          ...(p.supply > 0 && p.cost > 0 ? { keepRate: Math.max(0, 1 - p.cost / p.supply), keepFinal: p.settled } : {}),
        }
      : item.money?.amount ? { amount: item.money.amount } : {}),
    ...(item.qty.length ? { qty: item.qty } : {}),
    ...(last?.stage ? { prev: { type: last.type, stage: last.stage } } : {}),
    ...(wroteIn(item, month) ? {} : { idle: true }),
  };
}
