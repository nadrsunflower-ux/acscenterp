import "server-only";

// ============================================================
//  발주처 — 서버 쪽 모으기 (목록 · 상세 · 연락할 때)
// ------------------------------------------------------------
//  발주처 문서 · 프로젝트 · 견적 · 메일 색인을 읽어 화면 모양으로 만든다.
//  금액은 finance=true 일 때만 싣는다. 메일은 visibleTo(팀 공용 · 내 계정)만.
// ============================================================

import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { splitVat, type FinProjectDoc } from "@/lib/neander/finance/project";
import { quoteTotals, type FinQuoteDoc } from "@/lib/neander/finance/docs";
import { splitHiddenSections } from "@/lib/neander/projects/view";
import {
  NO_CLIENT,
  QUOTE_STATUS_TEXT,
  compareLeads,
  contactDue,
  isClient,
  kstDate,
  kstMs,
  kstToday,
  normEmail,
  normName,
  peerKeysOf,
  suggestClientFor,
  winRate,
  type ClientDoc,
  type ClientLead,
  type DueItem,
  type DueProject,
  type DueQuote,
  type InquiryInfo,
  type TimelineItem,
} from "../model";
import { METHOD_LABEL, SEND_STATUS_LABEL, type Campaign, type SendRecord } from "@/lib/neander/outreach/model";
import { findClientMail, readAllClientMail, type ClientMailEntry } from "./mail-index";

// ---- 화면에 보내는 모양 ------------------------------------------------

export interface ClientRow {
  id: string;
  name: string;
  kind: ClientDoc["kind"];
  aliases?: string[];
  domains?: string[];
  /** 첫 담당자 이름 · 담당자 수 */
  contact?: string;
  contacts: number;
  projects: number;
  won: number;
  lost: number;
  open: number;
  rate: number | null;
  /** 진행 중인 프로젝트 이름 (심사 중 · 진행 · 정기) */
  active: string[];
  lastContact?: { date: string; dir?: "in" | "out"; what: string };
  due?: DueItem;
  /** 재무 권한자에게만 — 수주한 프로젝트 계약금액(공급가액) 합 */
  contractSum?: number;
  /** 재무 권한자에게만 — 보낸 견적(공급가액) 합 */
  quotedSum?: number;
  /** 최근 행사 날 (끝난 것 포함) */
  lastEvent?: string;
  createdAt: number;
}

/** 「영업할 곳」 한 줄 */
export interface LeadRow extends ClientLead {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  lastContact?: ClientRow["lastContact"];
}

export interface DueRow {
  clientId: string;
  clientName: string;
  item: DueItem;
  contact?: string;
}

export interface UnlinkedProject {
  id: string;
  code: string;
  name: string;
  client?: string;
  status: string;
  suggestion?: { id: string; name: string };
}

export interface Candidate {
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  kinds: string[];
  date: number;
  subject: string;
  count: number;
  href?: string;
  /** 같은 회사 도메인의 발주처가 이미 있으면 — 담당자로 넣기를 권한다 */
  domainClient?: { id: string; name: string };
}

export interface ProjectLite {
  id: string;
  code: string;
  name: string;
  status: string;
  client?: string;
  startDate?: string;
  endDate?: string;
  deliveryDate?: string;
  /** 재무 권한자에게만 — 공급가액 */
  contract?: number;
}

export interface QuoteLite {
  id: string;
  projectId: string;
  quoteNo: string;
  title: string;
  status: string;
  date?: string;
  sentDate?: string;
  /** 재무 권한자에게만 — 공급가액 */
  supply?: number;
}

export interface SentFile {
  name: string;
  date: number;
  subject: string;
  href?: string;
}

export interface ClientDetail {
  client: ClientDoc & { hiddenSections?: number };
  projects: ProjectLite[];
  quotes: QuoteLite[];
  timeline: TimelineItem[];
  due: DueItem[];
  files: SentFile[];
  stats: { projects: number; won: number; lost: number; open: number; rate: number | null; contractSum?: number; quotedSum?: number; lastContact?: string };
  /** 이 발주처와 맞는 메일 주소 · 도메인 — 소통 기록이 비었을 때 「무엇으로 찾았나」 를 보인다 */
  keys: string[];
}

// ---- 읽기 --------------------------------------------------------------

/** 목록에 쓰는 칸만 — 메모(note · noteRich)는 길어서 상세에서만 읽는다 */
const LIST_FIELDS = ["name", "aliases", "kind", "domains", "contacts", "logs", "cadence", "lead", "createdAt"];

/** 발주처와 영업할 곳 모두 — 발주처만 쓸 때는 isClient 로 거른다 */
export async function readClients(db: Firestore): Promise<ClientDoc[]> {
  const snap = await db.collection(NEANDER_COL.clients).select(...LIST_FIELDS).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ClientDoc);
}

export async function readProjects(db: Firestore): Promise<FinProjectDoc[]> {
  const snap = await db.collection(NEANDER_COL.finProjects).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as FinProjectDoc);
}

export async function readQuotes(db: Firestore): Promise<FinQuoteDoc[]> {
  const snap = await db.collection(NEANDER_COL.finDocs).where("kind", "==", "quote").get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as FinQuoteDoc);
}

export async function readDismissed(db: Firestore): Promise<Set<string>> {
  const d = await db.collection(NEANDER_COL.clientMeta).doc("dismissed").get();
  return new Set(((d.data()?.emails as string[] | undefined) ?? []).map(normEmail));
}

// ---- 계산 -------------------------------------------------------------

const projectSupply = (p: FinProjectDoc) => splitVat(p.contractAmount ?? 0, p.vatMode).supply;

/** 견적을 보낸 날 — 서버가 찍은 sentAt, 없으면(예전 견적) 작성 중이 아니면 견적일 */
export const quoteSentDate = (q: FinQuoteDoc): string | undefined =>
  q.status === "draft" ? undefined : typeof q.sentAt === "number" ? kstDate(q.sentAt) : q.date || (q.updatedAt ? kstDate(q.updatedAt) : undefined);

const eventDate = (p: Pick<FinProjectDoc, "deliveryDate" | "startDate">) => p.deliveryDate ?? p.startDate;

const mailHref = (e: Pick<ClientMailEntry, "acct" | "box" | "id">) =>
  `/neander/mail?acct=${encodeURIComponent(e.acct)}&box=${e.box}&id=${encodeURIComponent(e.id)}`;

const INQUIRY_KIND_SHORT = (k: string) => (k.includes("요청") && !k.includes("견적") ? `${k.replace(/ 요청$/, "")} 요청` : k);

/** 메일 한 통 → 소통 기록 한 줄 */
function mailItem(e: ClientMailEntry): TimelineItem {
  const inq = e.inquiry;
  if (inq) {
    return {
      key: `m:${e.acct}:${e.box}:${e.id}`,
      kind: "inquiry",
      at: e.date,
      dir: "in",
      title: `홈페이지 ${INQUIRY_KIND_SHORT(inq.kind)}`,
      detail: [inq.name, inq.company, inq.event, inq.eventDate, inq.topic].filter(Boolean).join(" · ") || e.snippet,
      href: mailHref(e),
    };
  }
  const who = e.dir === "out" ? e.to.map((t) => t.name || t.address).slice(0, 2).join(", ") : e.from.name || e.from.address;
  return {
    key: `m:${e.acct}:${e.box}:${e.id}`,
    kind: "mail",
    at: e.date,
    dir: e.dir,
    title: e.subject || "(제목 없음)",
    detail: [who, e.snippet].filter(Boolean).join(" — "),
    href: mailHref(e),
    files: e.files?.length ? e.files : undefined,
  };
}

/** 이 발주처의 메일 · 손 기록에서 마지막으로 보낸 · 받은 날 */
function lastDates(logs: ClientDoc["logs"], mails: Pick<ClientMailEntry, "date" | "dir">[]) {
  let lastOut: string | undefined;
  let lastIn: string | undefined;
  const bump = (d: string, dir?: "in" | "out") => {
    if (dir !== "in" && (!lastOut || d > lastOut)) lastOut = d;
    if (dir !== "out" && (!lastIn || d > lastIn)) lastIn = d;
  };
  for (const l of logs ?? []) bump(l.date, l.dir);
  for (const m of mails) bump(kstDate(m.date), m.dir);
  return { lastOut, lastIn };
}

function dueProjects(ps: FinProjectDoc[]): DueProject[] {
  return ps.map((p) => ({ id: p.id, name: p.name, status: p.status, startDate: p.startDate, endDate: p.endDate, deliveryDate: p.deliveryDate }));
}

function dueQuotes(qs: FinQuoteDoc[]): DueQuote[] {
  return qs.map((q) => ({ projectId: q.projectId, quoteNo: q.quoteNo, status: q.status, sentDate: quoteSentDate(q) }));
}

/** 메일 색인 줄 하나가 어느 발주처의 것인가 — 열쇠 → 발주처 id */
function keyIndex(clients: ClientDoc[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const c of clients) for (const k of peerKeysOf(c)) m.set(k, [...(m.get(k) ?? []), c.id]);
  return m;
}

// ---- 목록 -------------------------------------------------------------

export async function buildList(db: Firestore, viewer: string, finance: boolean) {
  const today = kstToday();
  const [all, projects, quotes, mails, dismissed] = await Promise.all([
    readClients(db),
    readProjects(db),
    readQuotes(db),
    readAllClientMail(db, viewer),
    readDismissed(db),
  ]);
  const clients = all.filter(isClient);
  const byClient = new Map<string, FinProjectDoc[]>();
  for (const p of projects) if (p.clientId && p.clientId !== NO_CLIENT) byClient.set(p.clientId, [...(byClient.get(p.clientId) ?? []), p]);
  const quotesByProject = new Map<string, FinQuoteDoc[]>();
  for (const q of quotes) quotesByProject.set(q.projectId, [...(quotesByProject.get(q.projectId) ?? []), q]);

  // 메일은 영업할 곳에도 붙인다(마지막 연락). 새 후보를 거를 때는 발주처의 열쇠만 본다
  const allKeys = keyIndex(all);
  const keys = keyIndex(clients);
  const mailsByClient = new Map<string, ClientMailEntry[]>();
  for (const e of mails) {
    const owners = new Set(e.peers.flatMap((p) => allKeys.get(p) ?? []));
    for (const id of owners) mailsByClient.set(id, [...(mailsByClient.get(id) ?? []), e]);
  }

  const due: DueRow[] = [];
  const rows: ClientRow[] = all.map((c) => {
    const ps = byClient.get(c.id) ?? [];
    const qs = ps.flatMap((p) => quotesByProject.get(p.id) ?? []);
    const ms = mailsByClient.get(c.id) ?? [];
    const { lastOut, lastIn } = lastDates(c.logs, ms);
    const items = contactDue({ cadence: c.cadence, projects: dueProjects(ps), quotes: dueQuotes(qs), lastOut, lastIn, today });
    const contact = c.contacts?.[0]?.name;
    for (const item of items) due.push({ clientId: c.id, clientName: c.name, item, contact });
    const wr = winRate(ps.map((p) => p.status));
    // 마지막 연락 — 손 기록 · 메일 중 가장 늦은 것
    const lastLog = [...(c.logs ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)[0];
    const lastMail = [...ms].sort((a, b) => b.date - a.date)[0];
    let lastContact: ClientRow["lastContact"];
    if (lastMail && (!lastLog || kstDate(lastMail.date) >= lastLog.date)) {
      lastContact = { date: kstDate(lastMail.date), dir: lastMail.dir, what: lastMail.inquiry ? `홈페이지 ${lastMail.inquiry.kind}` : lastMail.subject };
    } else if (lastLog) {
      lastContact = { date: lastLog.date, dir: lastLog.dir, what: lastLog.text.split("\n")[0].slice(0, 80) };
    }
    const events = ps.map(eventDate).filter((d): d is string => !!d).sort();
    return {
      id: c.id,
      name: c.name,
      kind: c.kind,
      aliases: c.aliases,
      domains: c.domains,
      contact,
      contacts: c.contacts?.length ?? 0,
      projects: ps.length,
      ...wr,
      active: ps.filter((p) => ["planning", "active", "ongoing"].includes(p.status)).map((p) => p.name),
      lastContact,
      due: items[0],
      contractSum: finance ? ps.filter((p) => p.status !== "cancelled" && p.status !== "planning" && p.status !== "hold").reduce((a, p) => a + projectSupply(p), 0) : undefined,
      quotedSum: finance ? qs.filter((q) => q.status !== "draft").reduce((a, q) => a + quoteTotals(q).supply, 0) : undefined,
      lastEvent: events[events.length - 1],
      createdAt: c.createdAt,
    };
  });
  due.sort((a, b) => a.item.date.localeCompare(b.item.date));

  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const leads: LeadRow[] = all
    .filter((c) => c.lead)
    .map((c) => ({
      ...c.lead!,
      id: c.id,
      name: c.name,
      phone: c.contacts?.find((p) => p.phone)?.phone,
      email: c.contacts?.find((p) => p.email)?.email,
      lastContact: rowOf.get(c.id)?.lastContact,
    }))
    .sort(compareLeads);

  // 연결 안 된 프로젝트 — 「발주처 없음」 은 뺀다
  const unlinked: UnlinkedProject[] = projects
    .filter((p) => !p.clientId)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .map((p) => {
      const s = suggestClientFor(p, clients);
      const hit = s ? clients.find((c) => c.id === s) : undefined;
      return { id: p.id, code: p.code, name: p.name, client: p.client, status: p.status, suggestion: hit ? { id: hit.id, name: hit.name } : undefined };
    });

  // 새 발주처 후보 — 홈페이지로 연락했는데 아직 어느 발주처와도 안 맞는 주소
  const byEmail = new Map<string, Candidate>();
  for (const e of mails) {
    const inq: InquiryInfo | undefined = e.inquiry;
    if (!inq?.email) continue;
    const email = normEmail(inq.email);
    if (dismissed.has(email) || keys.has(email)) continue;
    const domain = `@${email.split("@")[1]}`;
    const domainOwner = (keys.get(domain) ?? allKeys.get(email) ?? allKeys.get(domain))?.[0];
    const prev = byEmail.get(email);
    if (prev) {
      prev.count++;
      if (!prev.kinds.includes(inq.kind)) prev.kinds.push(inq.kind);
      if (e.date > prev.date) Object.assign(prev, { date: e.date, subject: e.subject, href: mailHref(e) });
      prev.company ??= inq.company;
      prev.phone ??= inq.phone;
      continue;
    }
    // 같은 회사로 보이는 발주처 — 회사 도메인이 같거나, 적은 회사 이름이 발주처 이름 · 다른 이름과 같으면
    const byName = inq.company ? [...clients, ...all].find((c) => [c.name, ...(c.aliases ?? [])].some((n) => normName(n) && normName(n) === normName(inq.company))) : undefined;
    const hit = domainOwner ? all.find((c) => c.id === domainOwner) : byName;
    const dc = hit?.lead?.clientId ? (clients.find((c) => c.id === hit.lead!.clientId) ?? hit) : hit;
    byEmail.set(email, {
      email,
      name: inq.name,
      company: inq.company,
      phone: inq.phone,
      kinds: [inq.kind],
      date: e.date,
      subject: e.subject,
      count: 1,
      href: mailHref(e),
      domainClient: dc ? { id: dc.id, name: dc.name } : undefined,
    });
  }
  // 이미 프로젝트 메모에 그 주소가 적힌 고객(발주처 연결 전)은 후보가 아니라 「연결 대기」 쪽이다
  const noted = projects.map((p) => `${p.client ?? ""}\n${p.note ?? ""}`.toLowerCase()).join("\n");
  const candidates = [...byEmail.values()].filter((c) => !noted.includes(c.email)).sort((a, b) => b.date - a.date);

  const clientIds = new Set(clients.map((c) => c.id));
  return { clients: rows.filter((r) => clientIds.has(r.id)).sort((a, b) => a.name.localeCompare(b.name, "ko")), leads, due, unlinked, candidates };
}

// ---- 상세 -------------------------------------------------------------

export async function buildDetail(db: Firestore, id: string, viewer: string, finance: boolean): Promise<ClientDetail | null> {
  const snap = await db.collection(NEANDER_COL.clients).doc(id).get();
  if (!snap.exists) return null;
  const c = { id: snap.id, ...snap.data() } as ClientDoc;
  const [projectsSnap, quotesAll, offersSnap] = await Promise.all([
    db.collection(NEANDER_COL.finProjects).where("clientId", "==", id).get(),
    readQuotes(db),
    db.collection(NEANDER_COL.outreachSends).where("clientId", "==", id).get(),
  ]);
  const ps = projectsSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as FinProjectDoc);
  const pids = new Set(ps.map((p) => p.id));
  const qs = quotesAll.filter((q) => pids.has(q.projectId));
  const keys = peerKeysOf(c);
  const mails = keys.length ? await findClientMail(db, keys, viewer) : [];
  const today = kstToday();

  const timeline: TimelineItem[] = [];
  for (const m of mails) timeline.push(mailItem(m));
  for (const l of c.logs ?? []) {
    timeline.push({ key: `l:${l.id}`, kind: "log", at: kstMs(l.date) + (l.at % 86_400_000) / 1000, dateOnly: true, dir: l.dir, title: l.text.split("\n")[0].slice(0, 120), detail: l.text.includes("\n") ? l.text : undefined, by: l.by, logId: l.id, logKind: l.kind });
  }
  // 시즌 영업으로 보낸 제안 — 메일은 위의 메일 줄로 이미 보이므로 우편 · 대면 · 제휴 창구 · 입찰만
  const offers = offersSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as SendRecord).filter((s) => s.sentDate && s.method !== "mail");
  const seasons = new Map(offers.length ? (await db.getAll(...[...new Set(offers.map((s) => s.campaignId))].map((c) => db.collection(NEANDER_COL.outreachCampaigns).doc(c)))).map((d) => [d.id, (d.data() as Campaign | undefined)?.season ?? d.id]) : []);
  for (const s of offers) {
    timeline.push({ key: `o:${s.id}`, kind: "log", at: kstMs(s.sentDate!), dateOnly: true, dir: "out", title: `시즌 제안 ${s.step}차 (${METHOD_LABEL[s.method]}) — ${seasons.get(s.campaignId)}`, detail: [s.status === "sent" ? "" : SEND_STATUS_LABEL[s.status], s.memo].filter(Boolean).join(" · ") || undefined, href: `/neander/outreach?campaign=${s.campaignId}#records` });
  }
  const pname = new Map(ps.map((p) => [p.id, p.name]));
  for (const q of qs) {
    const sent = quoteSentDate(q);
    const at = typeof q.sentAt === "number" ? q.sentAt : sent ? kstMs(sent) : q.createdAt;
    timeline.push({
      key: `q:${q.id}`,
      kind: "quote",
      at,
      dateOnly: typeof q.sentAt !== "number",
      dir: q.status === "draft" ? undefined : "out",
      title: `견적 ${q.quoteNo} ${QUOTE_STATUS_TEXT[q.status] ?? q.status}`,
      detail: [q.title, pname.get(q.projectId)].filter(Boolean).join(" · "),
      href: `/neander/projects/${q.projectId}`,
      projectId: q.projectId,
      amount: finance ? quoteTotals(q).supply : undefined,
    });
  }
  for (const p of ps) {
    timeline.push({ key: `p:${p.id}`, kind: "project", at: p.createdAt, title: `프로젝트 등록 — ${p.name}`, detail: p.code, href: `/neander/projects/${p.id}`, projectId: p.id });
    const ev = eventDate(p);
    if (ev && ev <= today) timeline.push({ key: `e:${p.id}`, kind: "event", at: kstMs(ev), dateOnly: true, title: `행사 — ${p.name}`, detail: p.status === "cancelled" ? "취소됨" : undefined, href: `/neander/projects/${p.id}`, projectId: p.id });
  }
  timeline.sort((a, b) => b.at - a.at);

  const { lastOut, lastIn } = lastDates(c.logs, mails);
  const due = contactDue({ cadence: c.cadence, projects: dueProjects(ps), quotes: dueQuotes(qs), lastOut, lastIn, today });
  const files: SentFile[] = mails
    .filter((m) => m.dir === "out" && m.files?.length)
    .sort((a, b) => b.date - a.date)
    .flatMap((m) => m.files.map((name) => ({ name, date: m.date, subject: m.subject, href: mailHref(m) })));
  const wr = winRate(ps.map((p) => p.status));
  const memo = finance ? { note: c.note, noteRich: c.noteRich, blocks: [] } : splitHiddenSections(c.note, c.noteRich);
  const lastContact = [lastOut, lastIn].filter(Boolean).sort().pop();

  return {
    client: { ...c, note: memo.note, noteRich: memo.noteRich, hiddenSections: memo.blocks.length || undefined },
    projects: ps
      .sort((a, b) => (eventDate(b) ?? "").localeCompare(eventDate(a) ?? "") || (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .map((p) => ({ id: p.id, code: p.code, name: p.name, status: p.status, client: p.client, startDate: p.startDate, endDate: p.endDate, deliveryDate: p.deliveryDate, contract: finance ? projectSupply(p) : undefined })),
    quotes: qs
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
      .map((q) => ({ id: q.id, projectId: q.projectId, quoteNo: q.quoteNo, title: q.title, status: q.status, date: q.date, sentDate: quoteSentDate(q), supply: finance ? quoteTotals(q).supply : undefined })),
    timeline,
    due,
    files,
    stats: {
      projects: ps.length,
      ...wr,
      contractSum: finance ? ps.filter((p) => !["cancelled", "planning", "hold"].includes(p.status)).reduce((a, p) => a + projectSupply(p), 0) : undefined,
      quotedSum: finance ? qs.filter((q) => q.status !== "draft").reduce((a, q) => a + quoteTotals(q).supply, 0) : undefined,
      lastContact,
    },
    keys,
  };
}

/** 대시보드 카드 — 이번 주(7일 안) 연락할 곳만 */
export async function buildDue(db: Firestore, viewer: string): Promise<DueRow[]> {
  const { due } = await buildList(db, viewer, false);
  const until = new Date(Date.now() + 9 * 3600_000 + 7 * 86_400_000).toISOString().slice(0, 10);
  return due.filter((d) => d.item.date <= until);
}
