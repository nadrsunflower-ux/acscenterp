import "server-only";

// ============================================================
//  화면 한 벌 — 저장된 판단 + 지금 장부로 점수와 금액을 다시 낸다
// ------------------------------------------------------------
//  점수는 저장해 두고 읽는 것이 아니라 볼 때마다 계산한다. 그래서 입금 · 확인 · 이의 · 감사가
//  바뀌면 다음 화면부터 바로 바뀐다. 확정한 달만 확정할 때의 숫자로 굳는다.
// ============================================================
import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import type { FinQuoteDoc } from "@/lib/neander/finance/docs";
import { canonical } from "../chain";
import { itemsAt, linksAt, sinceOf } from "../content";
import { settle, type Settlement } from "../engine";
import { nextMonth, prevMonth, type CarriedItem, type Exec, type LogRow, type MonthDoc, type PerfItem, type PerfLink } from "../model";
import type { Pc } from "../pcs";
import { RULE_VERSION } from "../rules";
import { afterCounted, readProjects, type ProjectFact } from "./facts";
import { kstToday } from "./input";
import { auditDue, pendingOf, refresh, type Pending } from "./state";
import { auditLock, emptyMonth, isHeld, pcsNow, readAll, refs, sha256, type Gate, type Head } from "./store";

export type ItemView = PerfItem & Pending;
export interface PerfData {
  month: string;
  /** 「이번 달」 로 세기 시작하는 날 — 앞 달을 말일 전에 확정했으면 1일보다 앞이다 */
  since: string;
  months: string[];
  today: string;
  me: string;
  execs: Exec[];
  items: ItemView[];
  links: PerfLink[];
  doc: MonthDoc;
  settlement: Settlement;
  /** 지난달까지 인정한 것 — 브라우저가 같은 계산을 다시 해 볼 때 쓴다 */
  carry: Record<string, CarriedItem>;
  digest: string;
  needsAudit: boolean;
  auditing: boolean;
  /** 감사가 잇달아 실패한 까닭 */
  auditError?: string;
  /** 아직 확정하지 않은 앞 달 — 그 달부터 확정해야 이 달을 확정할 수 있다 */
  openBefore?: string;
  projects: Record<string, ProjectFact>;
  log: LogRow[];
  head: Pick<Head, "seq" | "hash" | "rev">;
  /** 심사 AI 를 부르는 PC */
  pcs: Pc[];
  rule: string;
  /** 아직 네 사람에게 열지 않았다 — 먼저 보는 사람만 들어온다 */
  preview: boolean;
}

export function monthsFrom(start: string, today: string): string[] {
  const out: string[] = [];
  for (let m = today.slice(0, 7); m >= start && out.length < 60; m = prevMonth(m)) out.push(m);
  return out.length ? out : [start];
}

/** 먼저 보일 달 — 이번 달에 올라온 것이 아직 없고 지난달을 확정하지 않았으면 지난달. 달이 바뀐 첫날에 빈 화면부터 보이지 않게 */
export async function homeOf(db: Firestore, gate: Gate): Promise<string> {
  const now = kstToday().slice(0, 7);
  const last = prevMonth(now);
  if (last < gate.settings.startMonth) return now;
  const { items, months } = refs(db);
  const [was, ...here] = await Promise.all([months.doc(last).get(), ...["month", "at"].map((k) => items.where(k, "==", now).limit(1).get())]);
  return was.data()?.status === "closed" || here.some((x) => !(x as FirebaseFirestore.QuerySnapshot).empty) ? now : last;
}

export interface Computed {
  items: PerfItem[];
  links: PerfLink[];
  doc: MonthDoc;
  settlement: Settlement;
  carry: Record<string, CarriedItem>;
  projects: Map<string, ProjectFact>;
  since: string;
  openBefore?: string;
}
/** 한 달을 계산한다. 내용도 그 달에 적힌 것으로 보고, 앞달이 아직 확정되지 않았으면 그 달도 지금 값으로 이어 간다 */
export async function compute(db: Firestore, gate: Gate, month: string): Promise<Computed> {
  const { items: all, links: bonds, months } = await readAll(db);
  const docOf = (m: string) => months.find((d) => d.month === m) ?? emptyMonth(m);
  const execs = gate.settings.execs;
  let carry: Record<string, CarriedItem> = {};
  const seen = async (m: string) => {
    const items = itemsAt(all, m);
    return { items, links: linksAt(bonds, m), projects: afterCounted(await readProjects(db, items.map((i) => i.money?.projectId ?? ""), m), items, carry) };
  };
  let openBefore: string | undefined;
  for (let m = gate.settings.startMonth; m < month; m = nextMonth(m)) {
    const d = docOf(m);
    if (d.closed) carry = d.closed.items;
    else {
      const { items: then, links, projects } = await seen(m);
      const items = refresh(then, links, m, projects, carry);
      // 심사하지 못한 성과가 남았거나 장부만 움직인 달도 그 달부터 — 뒤 달이 확정되면 앞 달은 더 고칠 수 없다
      if (items.some((i) => !i.void && (i.months[m] || pendingOf(i, m, { items, links, projects }).dirty))) openBefore ??= m;
      carry = settle({ month: m, execs, items, links, doc: d, carry }).carry;
    }
  }
  const doc = docOf(month);
  const { items: now, links, projects } = await seen(month);
  const items = doc.closed ? now : refresh(now, links, month, projects, carry);
  return { items, links, doc, carry, projects, since: sinceOf(month, docOf(prevMonth(month))), ...(openBefore ? { openBefore } : {}), settlement: frozen(settle({ month, execs, items, links, doc, carry }), doc) };
}
/** 앞 달까지 인정한 것만 — 심사 하나마다 부르므로, 첫 달이거나 앞 달이 확정됐으면 모든 성과를 읽어 계산하지 않는다 */
export async function carryOf(db: Firestore, gate: Gate, month: string): Promise<Computed["carry"]> {
  if (month <= gate.settings.startMonth) return {};
  const before = (await refs(db).months.doc(prevMonth(month)).get()).data() as MonthDoc | undefined;
  return before?.closed?.items ?? (await compute(db, gate, month)).carry;
}
/** 확정한 달은 확정할 때의 계산 그대로 — 나중에 계산식을 고쳐도 지난 달은 움직이지 않는다 */
const frozen = (s: Settlement, { closed }: MonthDoc): Settlement => (closed?.settlement ? { ...closed.settlement, carry: closed.items } : s);

/** 네 사람이 동의하는 숫자의 지문 — 금액 · 점수가 한 자리라도 바뀌거나 연습 달로 바꾸면 달라져 동의를 다시 받는다 */
export const digestOf = (s: Settlement, { trial }: Pick<MonthDoc, "trial">) =>
  sha256(canonical({ month: s.month, rule: RULE_VERSION, ...(trial ? { trial } : {}), won: Object.fromEntries(Object.entries(s.biz).map(([b, r]) => [b, r.won])), points: Object.fromEntries(Object.values(s.items).map((i) => [i.id, Math.round(i.points * 1000)])) }));

export async function buildView(db: Firestore, gate: Gate, month: string): Promise<PerfData> {
  const today = kstToday();
  const r = refs(db);
  // 번호를 먼저 읽는다 — 자료보다 새 번호를 보내면, 그 사이에 바뀐 것을 화면이 다시 받지 않는다
  const headSnap = await r.head.get();
  const [c, logSnap, pcs, lock] = await Promise.all([compute(db, gate, month), r.log.orderBy("seq", "desc").limit(60).get(), pcsNow(db), auditLock(db, month).get().then((d) => d.data())]);
  const needsAudit = auditDue(c.items, c.doc, month);
  const head = { seq: 0, hash: "", rev: 0, ...(headSnap.data() ?? {}) } as Head;
  return {
    month, since: c.since, today, months: monthsFrom(gate.settings.startMonth, today), me: gate.me.id, execs: gate.execs,
    items: c.doc.status === "open" ? c.items.map((i) => ({ ...i, ...pendingOf(i, month, c) })) : c.items,
    links: c.links, doc: c.doc, settlement: c.settlement, carry: c.carry, digest: digestOf(c.settlement, c.doc),
    needsAudit, auditing: needsAudit && isHeld(lock), ...(needsAudit && lock?.error ? { auditError: String(lock.error) } : {}), ...(c.openBefore ? { openBefore: c.openBefore } : {}),
    projects: Object.fromEntries(c.projects),
    log: logSnap.docs.map((d) => d.data() as LogRow), head: { seq: head.seq, hash: head.hash, rev: head.rev },
    pcs, rule: RULE_VERSION, preview: !!gate.settings.preview?.length,
  };
}

/** 이 달에 보낸 견적 — 계약이 되지 않은 응대는 장부에 매출로 남지 않아 빠뜨리기 쉽다 */
export interface QuoteCount {
  sent: number;
  clients: number;
}
/** ERP 에는 있는데 아직 성과로 올라오지 않은 이 달의 계약 · 행사 — 스스로 말하지 않는 사람의 일이 빠지지 않게 */
export interface Candidate {
  projectId: string;
  code: string;
  name: string;
  client?: string;
  status: string;
  supply: number;
  start?: string;
  end?: string;
}
export async function candidatesOf(db: Firestore, month: string): Promise<{ candidates: Candidate[]; quotes: QuoteCount }> {
  const [projects, items, papers, before] = await Promise.all([
    db.collection(NEANDER_COL.finProjects).get(), refs(db).items.get(), db.collection(NEANDER_COL.finDocs).where("kind", "==", "quote").get(), refs(db).months.doc(prevMonth(month)).get(),
  ]);
  const used = new Set(items.docs.filter((d) => !d.data().void).map((d) => d.data().money?.projectId).filter(Boolean));
  const from = sinceOf(month, before.data() as MonthDoc | undefined);
  const until = `${month}-31`;
  const dayOf = (ms: unknown) => (Number(ms) > 0 ? new Date(Number(ms) + 9 * 3600_000).toISOString().slice(0, 10) : undefined);
  const inMonth = (x?: string) => !!x && x >= from && x <= until;
  const ids = projects.docs.filter((d) => {
    const p = d.data();
    if (used.has(d.id) || p.status === "cancelled") return false;
    return inMonth(p.startDate) || inMonth(p.endDate) || inMonth(p.deliveryDate) || inMonth(dayOf(p.createdAt));
  }).map((d) => d.id);
  const facts = await readProjects(db, ids, month);
  const sent = papers.docs.map((d) => d.data() as FinQuoteDoc).filter((d) => d.status !== "draft" && inMonth(dayOf(d.sentAt) ?? d.date));
  return {
    candidates: [...facts.values()].filter((p) => p.signed !== false && p.supply > 0).map((p) => ({ projectId: p.id, code: p.code, name: p.name, client: p.client, status: p.status, supply: p.supply, start: p.start, end: p.end })).sort((a, b) => b.supply - a.supply),
    quotes: { sent: sent.length, clients: new Set(sent.map((d) => d.recipient.replace(/\s/g, ""))).size },
  };
}
