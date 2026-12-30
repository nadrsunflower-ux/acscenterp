import "server-only";

// ============================================================
//  시즌 영업 — 받는 주소의 발송 판정 (서버)
// ------------------------------------------------------------
//  규칙은 model.ts judge(). 여기는 주소에 맞는 발주처 · 프로젝트 · 동의 기록을 모으기만 한다.
//  6개월은 프로젝트에서 그때그때 센다 — 명단으로 저장하지 않는다.
// ============================================================

import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { NO_CLIENT, domainOf, isFreeDomain, kstToday, normEmail, type ClientDoc } from "@/lib/neander/clients/model";
import { isInstallmentReceived, isReceived, type FinProjectDoc } from "@/lib/neander/finance/project";
import { judge, tradeStateOf, tradeUntil, type ConsentEvent, type TradeProject, type TradeState, type Verdict } from "../model";

const readCol = async <T>(db: Firestore, name: string): Promise<T[]> => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as T);

export const readConsents = (db: Firestore) => readCol<ConsentEvent>(db, NEANDER_COL.outreachConsents);

const inBooks = (p: FinProjectDoc) =>
  (p.installments ?? []).some((i) => isInstallmentReceived(i) && i.amount > 0) || (p.revenues ?? []).some((r) => isReceived(r) && r.amount > 0);

export interface TradeBook {
  /** 발주처 id → 거래 */
  byClient: Map<string, TradeProject[]>;
  clients: ClientDoc[];
  projects: FinProjectDoc[];
  today: string;
}

/** 프로젝트 → 거래 판정용. 입금 회차에 받은 기록이 없으면 원장의 수입도 본다 */
export async function toTrades(db: Firestore, projects: FinProjectDoc[], today: string): Promise<Map<string, TradeProject>> {
  const unsure = projects.filter((p) => p.status === "done" && p.contractAmount > 0 && p.endDate && today <= tradeUntil(p.endDate) && !inBooks(p)).map((p) => p.code);
  const income = new Set<string>();
  for (let i = 0; i < unsure.length; i += 30) {
    const snap = await db.collection(NEANDER_COL.finTransactions).where("projectCode", "in", unsure.slice(i, i + 30)).select("projectCode", "txType").get();
    for (const d of snap.docs) if (d.data().txType === "수입") income.add(String(d.data().projectCode));
  }
  return new Map(
    projects.map((p) => [
      p.id,
      { id: p.id, code: p.code, name: p.name, status: p.status, endDate: p.endDate, priced: (p.contractAmount ?? 0) > 0, paid: inBooks(p) || income.has(p.code) },
    ]),
  );
}

export async function loadTradeBook(db: Firestore): Promise<TradeBook> {
  const today = kstToday();
  // 메모는 길어서 읽지 않는다 — 영업할 곳(lead)까지 수백 곳이다
  const readBook = async () => (await db.collection(NEANDER_COL.clients).select("name", "aliases", "kind", "domains", "contacts", "address", "logs", "lead").get()).docs.map((d) => ({ id: d.id, ...d.data() }) as ClientDoc);
  const [clients, projects] = await Promise.all([readBook(), readCol<FinProjectDoc>(db, NEANDER_COL.finProjects)]);
  const trades = await toTrades(db, projects, today);
  const byClient = new Map<string, TradeProject[]>();
  for (const p of projects) if (p.clientId && p.clientId !== NO_CLIENT) byClient.set(p.clientId, [...(byClient.get(p.clientId) ?? []), trades.get(p.id)!]);
  return { byClient, clients, projects, today };
}

/** 이 주소가 속한 발주처들 — 담당자 주소가 같거나 회사 도메인이 같으면 */
export function clientsOfAddress(clients: ClientDoc[], address: string): ClientDoc[] {
  const a = normEmail(address);
  const d = domainOf(a);
  return clients.filter((c) => (c.contacts ?? []).some((p) => normEmail(p.email) === a) || (!isFreeDomain(d) && (c.domains ?? []).includes(d)));
}

/** 주소의 거래 — 주소로 찾은 발주처와, 그 주소를 쓰는 받는 곳의 발주처를 모두 본다 */
export function tradeOfAddress(book: TradeBook, address: string, clientId?: string): TradeState {
  const ids = new Set(clientsOfAddress(book.clients, address).map((c) => c.id));
  if (clientId) ids.add(clientId);
  return tradeStateOf([...ids].flatMap((id) => book.byClient.get(id) ?? []), book.today);
}

export function verdictFrom(book: TradeBook, consents: ConsentEvent[], address: string, campaignId?: string, clientId?: string): Verdict {
  const a = normEmail(address);
  return judge({ events: consents.filter((e) => e.address === a), trade: tradeOfAddress(book, a, clientId), today: book.today, campaignId });
}

/** 지금 이 순간의 판정 — 초안을 만들 때와 메일을 보낼 때 */
export async function judgeAddress(db: Firestore, address: string, campaignId: string, clientId?: string): Promise<Verdict> {
  const a = normEmail(address);
  const [book, snap] = await Promise.all([loadTradeBook(db), db.collection(NEANDER_COL.outreachConsents).where("address", "==", a).get()]);
  return verdictFrom(book, snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ConsentEvent), a, campaignId, clientId);
}
