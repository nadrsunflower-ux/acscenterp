import "server-only";

// ============================================================
//  시즌 영업 — 화면에 보내는 모양 모으기
// ------------------------------------------------------------
//  금액(후보의 추정 금액 · 수주 금액)은 finance=true 일 때만 싣는다.
//  할 일 · 성과 · 30일 겹침은 화면이 model.ts 의 같은 함수로 센다.
// ============================================================

import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { kstDate, kstToday, normEmail, type ClientDoc, type ClientKind } from "@/lib/neander/clients/model";
import { splitVat } from "@/lib/neander/finance/project";
import { WON_STATUSES } from "@/lib/neander/clients/model";
import { EQUIPMENT_KINDS, equipmentByDay, type EquipmentBlock, type EquipmentKind } from "@/lib/neander/finance/equipment";
import { listTemplates, mailChoices, type MailAccountChoice } from "@/lib/neander/clients/server/outreach";
import type { ResearchDoc } from "../research";
import {
  campaignsDue, placeKey, tradeStateOf, wasSent,
  type Campaign, type CheckItem, type ConsentEvent, type OutreachSettings, type SendRecord, type Target, type TargetJob, type TradeState, type Verdict,
} from "../model";
import { loadTradeBook, readConsents, toTrades, verdictFrom, type TradeBook } from "./judge";
import { emailsOf, readSettings, senderOf } from "./mail";

export interface TradeLite {
  kind: TradeState["kind"];
  projectId?: string;
  code?: string;
  name?: string;
  end?: string;
  until?: string;
}

export interface PlaceRow {
  key: string;
  targetId?: string;
  clientId?: string;
  /** 발주처 화면의 「영업할 곳」 — 문서는 발주처와 같은 곳에 있지만 아직 거래가 없다 */
  lead?: true;
  name: string;
  kind: ClientKind;
  aliases?: string[];
  jobs: TargetJob[];
  fit?: string;
  rank?: number;
  contact?: string;
  phone?: string;
  address?: string;
  formUrl?: string;
  note?: string;
  email?: string;
  emails: { address: string; name?: string; verdict: Verdict; byCampaign: Record<string, Verdict> }[];
  trade?: TradeLite;
}

export interface ProjectPick {
  id: string;
  code: string;
  name: string;
  status: string;
  clientId?: string;
  outreachId?: string;
}

export interface OutreachData {
  today: string;
  campaigns: Campaign[];
  places: PlaceRow[];
  sends: SendRecord[];
  consents: ConsentEvent[];
  research: ResearchDoc[];
  checklist: CheckItem[];
  settings: OutreachSettings & { senderPreview: { name: string; phone: string; address: string } };
  templates: { id: string; name: string; subject: string }[];
  accounts: MailAccountChoice[];
  projects: ProjectPick[];
  /** 상태는 「보냄」 인데 그 뒤 답장 메일이 들어온 기록 → 들어온 날 */
  answered: Record<string, string>;
  /** 발주처가 정해지지 않아 판정에 못 쓰는 거래 */
  unlinkedTrades: TradeLite[];
  /** 달마다 하루 최대로 나가는 장비 대수 */
  equipment: Record<string, Partial<Record<EquipmentKind, number>>>;
  /** 캠페인마다 수주한 프로젝트 — 금액은 재무 권한자에게만 */
  won: Record<string, { projects: number; amount?: number }>;
  financeAccess: boolean;
}

const readCol = async <T>(db: Firestore, name: string): Promise<T[]> => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as T);

const lite = (t: TradeState): TradeLite =>
  t.kind === "none"
    ? { kind: "none" }
    : { kind: t.kind, projectId: t.project.id, code: t.project.code, name: t.project.name, ...("until" in t ? { end: t.end, until: t.until } : {}) };

const jobsFor = (jobs: TargetJob[] | undefined, finance: boolean) => (jobs ?? []).map((j) => (finance ? j : { ...j, budgetWon: undefined }));

/** 받는 곳 명단 — 발주처 + 영업할 곳 + 아직 발주처가 아닌 후보. 발주처로 옮긴 후보의 행사는 그 발주처 줄에 얹는다 */
function buildPlaces(targets: Target[], sends: SendRecord[], consents: ConsentEvent[], book: TradeBook, finance: boolean): PlaceRow[] {
  const campaignsOf = new Map<string, Set<string>>();
  for (const s of sends) campaignsOf.set(placeKey(s), (campaignsOf.get(placeKey(s)) ?? new Set()).add(s.campaignId));
  const emails = (key: string, target: Target | undefined, client: ClientDoc | undefined): PlaceRow["emails"] =>
    emailsOf(target, client).map((e) => ({
      ...e,
      verdict: verdictFrom(book, consents, e.address, undefined, client?.id),
      byCampaign: Object.fromEntries([...(campaignsOf.get(key) ?? [])].map((id) => [id, verdictFrom(book, consents, e.address, id, client?.id)])),
    }));
  const ids = new Set(book.clients.map((c) => c.id));
  const moved = new Map<string, Target[]>();
  for (const t of targets) if (t.clientId && ids.has(t.clientId)) moved.set(t.clientId, [...(moved.get(t.clientId) ?? []), t]);

  const rows: PlaceRow[] = [];
  for (const t of targets) {
    if (t.clientId && ids.has(t.clientId)) continue;
    const key = `t:${t.id}`;
    rows.push({
      key, targetId: t.id, name: t.name, kind: t.kind, jobs: jobsFor(t.jobs, finance), fit: t.fit, rank: t.rank, contact: t.contact, phone: t.phone,
      address: t.address, formUrl: t.formUrl, note: t.note, email: t.email, emails: emails(key, t, undefined),
    });
  }
  for (const c of book.clients) {
    const key = `c:${c.id}`;
    const from = moved.get(c.id) ?? [];
    // 발주처 문서가 따로 있는 영업할 곳은 그 발주처 줄 하나로 — 이미 이 줄로 넣은 기록이 있을 때만 남긴다
    if (c.lead?.clientId && ids.has(c.lead.clientId) && !campaignsOf.has(key) && !from.length) continue;
    const jobs = from.flatMap((t) => jobsFor(t.jobs, finance));
    if (c.lead?.event && !jobs.length) jobs.push({ event: c.lead.event });
    rows.push({
      key, clientId: c.id, lead: c.lead ? true : undefined, name: c.name, kind: c.kind, aliases: c.aliases, jobs, fit: from.find((t) => t.fit)?.fit,
      contact: c.contacts?.[0]?.name, phone: c.contacts?.find((p) => p.phone)?.phone, address: c.address, formUrl: from.find((t) => t.formUrl)?.formUrl,
      emails: emails(key, undefined, c), trade: lite(tradeStateOf(book.byClient.get(c.id) ?? [], book.today)),
    });
  }
  const order = (p: PlaceRow) => (!p.clientId ? 0 : p.lead ? 1 : 2);
  return rows.sort((a, b) => order(a) - order(b) || (a.rank ?? 9) - (b.rank ?? 9) || a.name.localeCompare(b.name, "ko"));
}

/** 「보냄」 기록마다 그 뒤 그 주소에서 온 메일이 있는가 — 날짜만 본다(제목 · 본문은 싣지 않는다) */
async function findAnswers(db: Firestore, sends: SendRecord[], places: PlaceRow[], clients: ClientDoc[]): Promise<Record<string, string>> {
  const waiting = sends.filter((s) => s.status === "sent" && s.sentDate);
  const byPlace = new Map(places.map((p) => [p.key, p]));
  const byClient = new Map(clients.map((c) => [c.id, c]));
  const addresses = [...new Set(waiting.flatMap((s) => byPlace.get(placeKey(s))?.emails.map((e) => e.address) ?? []))];
  const seen = new Map<string, number[]>();
  for (let i = 0; i < addresses.length; i += 30) {
    const part = addresses.slice(i, i + 30);
    const snap = await db.collection(NEANDER_COL.clientMail).where("peers", "array-contains-any", part).select("peers", "dir", "date", "from").get();
    for (const d of snap.docs) {
      const m = d.data();
      const from = normEmail(m.from?.address);
      if (m.dir === "in") seen.set(from, [...(seen.get(from) ?? []), Number(m.date)]);
    }
  }
  const out: Record<string, string> = {};
  for (const s of waiting) {
    const p = byPlace.get(placeKey(s));
    // 메일로 보냈으면 그 시각 뒤, 우편 · 대면이면 다음 날부터 — 보내기 전에 온 메일을 답장으로 세지 않는다
    const after = s.mail?.at ?? Date.parse(`${s.sentDate}T00:00:00+09:00`) + 86_400_000;
    const mails = (p?.emails ?? []).flatMap((e) => seen.get(e.address) ?? []).filter((t) => t > after);
    const logs = (s.clientId ? byClient.get(s.clientId)?.logs ?? [] : []).filter((l) => l.dir === "in" && l.date > s.sentDate!).map((l) => l.date);
    const first = [...mails.map(kstDate), ...logs].sort()[0];
    if (first) out[s.id] = first;
  }
  return out;
}

export async function buildAll(db: Firestore, viewer: string, finance: boolean): Promise<OutreachData> {
  const [campaigns, targets, sends, consents, research, metaDocs, settings, templates, accounts, book, schedules] = await Promise.all([
    readCol<Campaign>(db, NEANDER_COL.outreachCampaigns),
    readCol<Target>(db, NEANDER_COL.outreachTargets),
    readCol<SendRecord>(db, NEANDER_COL.outreachSends),
    readConsents(db),
    readCol<ResearchDoc>(db, NEANDER_COL.outreachResearch),
    readCol<CheckItem>(db, NEANDER_COL.outreachMeta),
    readSettings(db),
    listTemplates(db),
    mailChoices(db, viewer),
    loadTradeBook(db),
    readCol<EquipmentBlock>(db, NEANDER_COL.schedules),
  ]);
  const places = buildPlaces(targets, sends, consents, book, finance);
  const loose = book.projects.filter((p) => !p.clientId);
  const looseTrades = [...(await toTrades(db, loose, book.today)).values()].map((p) => lite(tradeStateOf([p], book.today))).filter((t) => ["running", "ended", "need-paid"].includes(t.kind));

  const equipment: OutreachData["equipment"] = {};
  for (const [day, use] of equipmentByDay(book.projects, schedules)) {
    const m = (equipment[day.slice(0, 7)] ??= {});
    for (const k of EQUIPMENT_KINDS) m[k] = Math.max(m[k] ?? 0, use.used[k] ?? 0);
  }

  const won: OutreachData["won"] = {};
  for (const p of book.projects) {
    if (!p.outreachId || !WON_STATUSES.has(p.status)) continue;
    const w = (won[p.outreachId] ??= { projects: 0, amount: finance ? 0 : undefined });
    w.projects++;
    if (finance) w.amount = (w.amount ?? 0) + splitVat(p.contractAmount ?? 0, p.vatMode).supply;
  }

  const sender = senderOf(settings, "");
  return {
    today: book.today,
    campaigns: campaigns.sort((a, b) => a.code.localeCompare(b.code)),
    places,
    sends,
    consents: consents.sort((a, b) => b.at - a.at),
    research,
    checklist: metaDocs.filter((d) => d.id.startsWith("check-")).sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9")),
    settings: { ...settings, senderPreview: { name: sender.name, phone: sender.phone, address: sender.address } },
    templates: templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject })),
    accounts,
    projects: book.projects
      .filter((p) => p.status !== "cancelled" || p.outreachId)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .map((p) => ({ id: p.id, code: p.code, name: p.name, status: p.status, clientId: p.clientId, outreachId: p.outreachId })),
    answered: await findAnswers(db, sends, places, book.clients),
    unlinkedTrades: looseTrades,
    equipment,
    won,
    financeAccess: finance,
  };
}

export interface WeekCampaign {
  id: string;
  code: string;
  season: string;
  priority: Campaign["priority"];
  date: string;
  step: 1 | 2;
  waiting: number;
}

/** 대시보드 카드 — 오늘부터 7일 안에 보낼 캠페인 */
export async function buildWeek(db: Firestore): Promise<WeekCampaign[]> {
  const today = kstToday();
  const [campaigns, sends] = await Promise.all([readCol<Campaign>(db, NEANDER_COL.outreachCampaigns), readCol<SendRecord>(db, NEANDER_COL.outreachSends)]);
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const out: WeekCampaign[] = campaignsDue(campaigns, sends, today, 7)
    .filter((d) => !d.late)
    .map((d) => ({ id: d.campaign.id, code: d.campaign.code, season: d.campaign.season, priority: d.campaign.priority, date: d.date, step: 1, waiting: d.waiting }));
  // 2차는 1차를 보낸 캠페인만 — 답이 없는 곳이 남아 있을 때
  for (const c of campaigns) {
    if (c.status === "done" || c.status === "skipped" || !c.send2 || c.send2 < today || c.send2 > until) continue;
    const mine = sends.filter((s) => s.campaignId === c.id);
    const second = new Set(mine.filter((s) => s.step === 2 && wasSent(s)).map(placeKey));
    const waiting = mine.filter((s) => s.step === 1 && s.status === "sent" && !second.has(placeKey(s))).length;
    if (waiting) out.push({ id: c.id, code: c.code, season: c.season, priority: c.priority, date: c.send2, step: 2, waiting });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.priority.localeCompare(b.priority));
}
