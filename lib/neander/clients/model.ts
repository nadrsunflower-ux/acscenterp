// ============================================================
//  발주처 (2026-12-03) — 한 회사(또는 개인 기획자) = 한 기록
// ------------------------------------------------------------
//  예전에는 발주처가 프로젝트마다 손으로 적는 글자 한 줄(FinProjectDoc.client)이라
//  같은 고객이 일을 여러 번 줘도 묶어 볼 수 없었다. 이제 발주처 문서(neander_clients)가
//  사명 · 메일 도메인 · 담당자 · 메모 · 소통 기록 · 정기 연락을 갖고, 프로젝트는
//  clientId 로 그 문서를 가리킨다. 글자 칸(client)은 화면 표시용으로 그대로 둔다.
//
//  소통 기록은 저절로 모이는 것과 손으로 적는 것을 섞어 날짜순으로 보인다.
//    메일          ERP 메일함의 받은 · 보낸 메일 — 주소나 도메인이 맞으면 (server/mail-index.ts)
//    홈페이지      문의 · 견적 요청 · 자료 요청 알림 메일 — 회신 주소(replyTo)가 고객이다
//    견적          연결된 프로젝트의 견적서 — 작성 · 보냄 · 수주 · 거절
//    프로젝트      연결된 프로젝트의 등록 · 행사 날
//    손으로 적기   전화 · 미팅 · 카톡 · 방문 (ClientLog)
//
//  권한: 팀원 모두가 보고 고친다. 금액(계약금액 · 견적 금액 · 합계)은 재무 권한자에게만 싣는다.
//  메일은 팀 공용 계정의 것은 모두에게, 개인 계정의 것은 그 계정 주인에게만 보인다.
// ============================================================
import { reconcileNoteRich, sanitizeNoteRich, type NoteRich } from "@/lib/neander/finance/rich-note";

export const CLIENT_KINDS = ["agency", "public", "company", "person"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
export const CLIENT_KIND_LABEL: Record<ClientKind, string> = {
  agency: "대행사",
  public: "기관 · 학교",
  company: "기업",
  person: "개인",
};

export const LOG_KINDS = ["call", "meeting", "mail", "message", "visit", "etc"] as const;
export type LogKind = (typeof LOG_KINDS)[number];
export const LOG_KIND_LABEL: Record<LogKind, string> = {
  call: "전화",
  meeting: "미팅",
  mail: "메일",
  message: "카톡 · 문자",
  visit: "방문",
  etc: "기타",
};

/** 「발주처 없음」 — 사내 일(출장 · 내부 행사)처럼 발주처가 없는 프로젝트. 연결 대기 목록에 안 나온다 */
export const NO_CLIENT = "-";

export interface ClientContact {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  /** 직함 · 부서 · 맡은 일 */
  role?: string;
}

/** 손으로 적은 소통 한 줄 */
export interface ClientLog {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  kind: LogKind;
  /** 받음(in) · 보냄(out) — 모르면 비움 */
  dir?: "in" | "out";
  text: string;
  /** 적은 사람 (ERP 이메일) */
  by?: string;
  /** 적은 시각 (ms) — 같은 날 여러 줄의 순서 */
  at: number;
}

/** 정기 연락 — 주기를 정하면 마지막으로 연락한 날부터 센다. 날짜만 정하면 그날 한 번 */
export interface ClientCadence {
  /** 몇 달마다 (1~24) */
  everyMonths?: number;
  /** 다음 연락일 YYYY-MM-DD — 주기보다 이 날이 늦으면 이 날을 따른다(미루기) */
  nextDate?: string;
  /** 무엇을 보낼지 · 왜 연락하는지 */
  memo?: string;
}

// ---- 영업할 곳 -----------------------------------------------------------
//  아직 거래하지 않은 회사도 같은 문서(neander_clients)에 두되 lead 를 달아 가른다.
//  lead 가 있으면 「영업할 곳」 탭에만 나오고 발주처 목록 · 발주처 고르기 · 연결 추천 · 보고에는 안 나온다.
//  거래가 시작되면(발주처로 옮기기 · 같은 이름으로 발주처 만들기 · 새 후보에서 넣기) lead 를 떼어 발주처가 된다.

export const LEAD_GRADES = ["A", "B", "C"] as const;
export type LeadGrade = (typeof LEAD_GRADES)[number];
export const LEAD_GRADE_LABEL: Record<LeadGrade, string> = { A: "바로 제안", B: "확인 필요", C: "가능성 낮음" };

export interface ClientLead {
  grade: LeadGrade;
  /** 전화할 달 YYYY-MM */
  month?: string;
  /** 먼저 걸 순서 (1부터) — 있으면 목록 맨 위 */
  order?: number;
  /** 제안할 행사 */
  event?: string;
  /** 전화하기 전에 정할 것 · 조심할 것 한 줄 */
  warn?: string;
  /** 이미 거래해서 발주처 문서가 따로 있으면 그 id */
  clientId?: string;
}

/** 발주처인가 — 영업할 곳으로만 적어 둔 회사가 아니면 */
export const isClient = (c: Pick<ClientDoc, "lead">) => !c.lead;

/** 영업할 곳 순서 — 먼저 걸 순서 › 전화할 달 › 등급 › 이름 */
export function compareLeads(a: ClientLead & { name: string }, b: ClientLead & { name: string }): number {
  return (
    (a.order ?? 9999) - (b.order ?? 9999) ||
    (a.month ?? "9999").localeCompare(b.month ?? "9999") ||
    a.grade.localeCompare(b.grade) ||
    a.name.localeCompare(b.name, "ko")
  );
}

export interface ClientDoc {
  id: string;
  /** 사명 (개인이면 이름) */
  name: string;
  /** 다른 이름 — 영문명 · 줄임말 · 예전 이름. 검색 · 연결 추천이 함께 본다 */
  aliases?: string[];
  kind: ClientKind;
  /** 회사 메일 도메인 (bluestage.example) — 이 도메인 메일이 소통 기록에 붙는다. gmail · naver 같은 개인 메일 도메인은 넣지 않는다 */
  domains?: string[];
  website?: string;
  bizNo?: string;
  address?: string;
  contacts?: ClientContact[];
  note?: string;
  noteRich?: NoteRich;
  logs?: ClientLog[];
  cadence?: ClientCadence;
  /** 있으면 영업할 곳 */
  lead?: ClientLead;
  createdAt: number;
  createdBy?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export type ClientInput = Omit<ClientDoc, "id" | "createdAt" | "createdBy" | "updatedAt" | "updatedBy">;

// ---- 주소 · 도메인 ----------------------------------------------

/** 누구나 쓰는 메일 도메인 — 이걸로는 회사를 알 수 없어 도메인 맞추기에서 뺀다 */
export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "naver.com", "hanmail.net", "daum.net", "kakao.com", "nate.com",
  "hotmail.com", "outlook.com", "outlook.kr", "live.com", "msn.com", "icloud.com", "me.com", "yahoo.com",
  "yahoo.co.kr", "korea.com", "empas.com", "paran.com", "hanmir.com", "lycos.co.kr", "dreamwiz.com", "chol.com",
]);

/** 우리 쪽 주소 — 상대(peers)로 치지 않는다 */
export const OWN_DOMAINS = new Set(["neander.co.kr", "acscent.co.kr"]);

export const normEmail = (s: string | undefined | null) => (s ?? "").trim().toLowerCase();
const EMAIL_RE = /^[^\s@<>()",;]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export const isEmail = (s: string) => EMAIL_RE.test(s.trim());
export const domainOf = (email: string) => normEmail(email).split("@")[1] ?? "";
export const isFreeDomain = (d: string) => FREE_MAIL_DOMAINS.has(d.toLowerCase());

/** 도메인 칸 정리 — 「@bluestage.example」 · 「https://www.x.com/」 도 받는다 */
export function normDomain(raw: string): string {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/^@/, "");
  s = s.split(/[/?#\s]/)[0] ?? "";
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : "";
}

/**
 * 이 발주처의 메일을 찾는 열쇠 — 담당자 주소(정확히) + 회사 도메인(「@도메인」).
 * 메일 색인의 peers 와 같은 모양이다.
 */
export function peerKeysOf(c: Pick<ClientDoc, "contacts" | "domains">): string[] {
  const out = new Set<string>();
  for (const p of c.contacts ?? []) if (p.email && isEmail(p.email)) out.add(normEmail(p.email));
  for (const d of c.domains ?? []) if (d && !isFreeDomain(d)) out.add(`@${d}`);
  return [...out];
}

/**
 * 메일 한 통의 상대 열쇠 — 우리 주소(ownAddresses · 우리 도메인)를 뺀 모든 주소와, 개인 메일이 아닌 도메인.
 */
export function peersOfAddresses(addresses: (string | undefined | null)[], ownAddresses: Set<string>): string[] {
  const out = new Set<string>();
  for (const raw of addresses) {
    const a = normEmail(raw);
    if (!a || !isEmail(a) || ownAddresses.has(a)) continue;
    const d = domainOf(a);
    if (OWN_DOMAINS.has(d)) continue;
    out.add(a);
    if (!isFreeDomain(d)) out.add(`@${d}`);
  }
  return [...out];
}

// ---- 이름 맞추기 --------------------------------------------------

/** 사명 비교용 — 법인 표기 · 괄호 속 · 띄어쓰기 · 문장부호를 떼고 소문자로 */
export function normName(s: string | undefined | null): string {
  return (s ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/주식회사|㈜|\(주\)|유한회사|사단법인|재단법인|\(사\)|\(재\)|co\.,?\s*ltd\.?|inc\.?|corp\.?|limited/gi, " ")
    .replace(/[\s·.,\-_'"&/]+/g, "")
    .toLowerCase();
}

/** 프로젝트 하나에 어울리는 발주처 — 이름이 같거나(정리한 뒤) 메모 속 메일 도메인이 같으면. 확실한 것 하나만 */
export function suggestClientFor(
  project: { client?: string; name?: string; note?: string },
  clients: Pick<ClientDoc, "id" | "name" | "aliases" | "domains" | "contacts">[],
): string | undefined {
  const label = normName(project.client);
  const hits = new Set<string>();
  if (label.length >= 2) {
    for (const c of clients) {
      const names = [c.name, ...(c.aliases ?? [])].map(normName).filter((n) => n.length >= 2);
      if (names.some((n) => n === label || (n.length >= 3 && label.includes(n)) || (label.length >= 3 && n.includes(label)))) hits.add(c.id);
    }
  }
  if (hits.size === 1) return [...hits][0];
  if (hits.size > 1) return undefined;
  const text = `${project.client ?? ""} ${project.note ?? ""}`;
  const mails = [...text.matchAll(/[^\s@<>()",;:·]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map((m) => normEmail(m[0]));
  for (const c of clients) {
    const keys = new Set(peerKeysOf(c));
    if (mails.some((m) => keys.has(m) || keys.has(`@${domainOf(m)}`))) hits.add(c.id);
  }
  return hits.size === 1 ? [...hits][0] : undefined;
}

// ---- 날짜 ---------------------------------------------------------

const DAY = 86_400_000;
/** 한국 시각 기준 YYYY-MM-DD */
export const kstDate = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
export const kstToday = () => kstDate(Date.now());
/** YYYY-MM-DD → 그날 한국 0시(ms) */
export const kstMs = (ymd: string) => Date.parse(`${ymd}T00:00:00+09:00`);
export const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
export const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

// ---- 정리(서버가 받기 전에) -----------------------------------------

const str = (v: unknown, max = 500): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim().slice(0, max);
  return s || undefined;
};
export const shortId = () => Math.random().toString(36).slice(2, 10);

export function sanitizeContact(raw: unknown): ClientContact | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const email = str(r.email, 200);
  const c: ClientContact = {
    id: str(r.id, 20) ?? shortId(),
    name: str(r.name, 60) ?? "",
    email: email && isEmail(email) ? normEmail(email) : undefined,
    phone: str(r.phone, 40),
    role: str(r.role, 80),
  };
  if (!c.name && !c.email && !c.phone) return null;
  return c;
}

export function sanitizeLog(raw: unknown, by?: string): ClientLog | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = str(r.text, 2000);
  if (!text) return null;
  const date = isYmd(r.date) ? r.date : kstToday();
  return {
    id: str(r.id, 20) ?? shortId(),
    date,
    kind: (LOG_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as LogKind) : "etc",
    dir: r.dir === "in" || r.dir === "out" ? r.dir : undefined,
    text,
    by: str(r.by, 120) ?? by,
    at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : Date.now(),
  };
}

export function sanitizeCadence(raw: unknown): ClientCadence | undefined {
  const r = (raw ?? {}) as Record<string, unknown>;
  const n = Math.round(Number(r.everyMonths));
  const c: ClientCadence = {
    everyMonths: Number.isFinite(n) && n >= 1 && n <= 24 ? n : undefined,
    nextDate: isYmd(r.nextDate) ? r.nextDate : undefined,
    memo: str(r.memo, 300),
  };
  return c.everyMonths || c.nextDate || c.memo ? c : undefined;
}

export function sanitizeLead(raw: unknown): ClientLead | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const order = Math.round(Number(r.order));
  return compact({
    grade: (LEAD_GRADES as readonly string[]).includes(String(r.grade)) ? (r.grade as LeadGrade) : "B",
    month: typeof r.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month) ? r.month : undefined,
    order: Number.isFinite(order) && order >= 1 && order <= 9998 ? order : undefined,
    event: str(r.event, 120),
    warn: str(r.warn, 200),
    clientId: str(r.clientId, 60),
  });
}

const compact = <T extends object>(o: T): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && !(Array.isArray(v) && v.length === 0)) out[k] = v;
  return out as T;
};

export type Sanitized<T> = { ok: true; value: T } | { ok: false; error: string };

export function sanitizeClient(raw: unknown): Sanitized<ClientInput> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const name = str(r.name, 120);
  if (!name) return { ok: false, error: "사명(이름)을 적어 주세요." };
  const kind = (CLIENT_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as ClientKind) : "company";
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const aliases = uniq((Array.isArray(r.aliases) ? r.aliases : []).map((a) => str(a, 120) ?? "")).filter((a) => a !== name).slice(0, 20);
  const domains = uniq((Array.isArray(r.domains) ? r.domains : []).map((d) => normDomain(String(d ?? "")))).filter((d) => !isFreeDomain(d) && !OWN_DOMAINS.has(d)).slice(0, 10);
  const contacts = (Array.isArray(r.contacts) ? r.contacts : []).map(sanitizeContact).filter((c): c is ClientContact => !!c).slice(0, 50);
  const logs = (Array.isArray(r.logs) ? r.logs : []).map((l) => sanitizeLog(l)).filter((l): l is ClientLog => !!l).slice(-500);
  const note = typeof r.note === "string" ? r.note.replace(/\r\n?/g, "\n").replace(/\s+$/, "").slice(0, 20_000) || undefined : undefined;
  return {
    ok: true,
    value: compact({
      name,
      aliases,
      kind,
      domains,
      website: str(r.website, 200),
      bizNo: str(r.bizNo, 20),
      address: str(r.address, 200),
      contacts,
      note,
      noteRich: reconcileNoteRich(note, sanitizeNoteRich(r.noteRich)),
      logs,
      cadence: sanitizeCadence(r.cadence),
      lead: sanitizeLead(r.lead),
    }) as ClientInput,
  };
}

// ---- 홈페이지 알림 메일 -----------------------------------------------

/** 사이트 알림 메일의 고객 정보 — 「[네안데르 문의] 이름」 제목과 「키: 값」 줄 본문 */
export interface InquiryInfo {
  /** 문의 · 견적 요청 · 회사소개서 요청 · 체험서비스 포트폴리오 요청 … */
  kind: string;
  name?: string;
  company?: string;
  email?: string;
  phone?: string;
  /** 견적 요청의 행사명 · 날짜 · 견적번호 */
  event?: string;
  eventDate?: string;
  quoteNo?: string;
  /** 자료 요청이면 어떤 자료 · 문의면 유형 */
  topic?: string;
}

export const INQUIRY_SUBJECT = /^\s*\[네안데르 ([^\]]+)\]\s*(.*)$/;

export function parseInquiry(subject: string, text: string | undefined): InquiryInfo | undefined {
  const m = INQUIRY_SUBJECT.exec(subject ?? "");
  if (!m) return undefined;
  const fields = new Map<string, string>();
  for (const line of (text ?? "").split("\n")) {
    const kv = /^\s*([^:：]{1,12})\s*[:：]\s*(.+?)\s*$/.exec(line);
    if (kv && !fields.has(kv[1].trim())) fields.set(kv[1].trim(), kv[2].trim());
  }
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = fields.get(k);
      if (v && v !== "-") return v.slice(0, 200);
    }
    return undefined;
  };
  const email = pick("이메일", "메일");
  return compact({
    kind: m[1].trim(),
    name: pick("이름", "담당자") ?? (m[2].split(/\s+—\s+|\s+-\s+/)[0]?.trim() || undefined),
    company: pick("회사", "회사명", "기관"),
    email: email && isEmail(email) ? normEmail(email) : undefined,
    phone: pick("연락처", "전화"),
    event: pick("행사명"),
    eventDate: pick("행사 일자", "행사일"),
    quoteNo: pick("견적번호"),
    topic: pick("자료", "유형"),
  }) as InquiryInfo;
}

// ---- 소통 기록 --------------------------------------------------------

export type TimelineKind = "mail" | "inquiry" | "log" | "quote" | "project" | "event";

export interface TimelineItem {
  key: string;
  kind: TimelineKind;
  /** 시각 (ms) — 날짜만 있는 것은 그날 한국 0시 */
  at: number;
  /** 날짜만 아는 것 (손 기록 · 행사 날) — 시각을 찍지 않는다 */
  dateOnly?: boolean;
  dir?: "in" | "out";
  title: string;
  detail?: string;
  /** 누르면 갈 곳 (메일 · 프로젝트) */
  href?: string;
  by?: string;
  files?: string[];
  /** 재무 권한자에게만 */
  amount?: number;
  projectId?: string;
  logId?: string;
  logKind?: LogKind;
}

/** 소통 기록에 쓰는 견적 상태 말 — 「견적 26-267 보냄」 */
export const QUOTE_STATUS_TEXT: Record<string, string> = { draft: "작성", sent: "보냄", accepted: "수주", rejected: "거절" };

// ---- 연락할 때 ----------------------------------------------------------

export type DueReason = "cadence" | "annual" | "quote";
export const DUE_REASON_LABEL: Record<DueReason, string> = {
  cadence: "정기 연락",
  annual: "작년 이맘때 행사",
  quote: "견적 답 기다림",
};

export interface DueItem {
  reason: DueReason;
  /** 연락할 날 YYYY-MM-DD (지났을 수도 있다) */
  date: string;
  label: string;
  projectId?: string;
}

export interface DueProject {
  id: string;
  name: string;
  status: string;
  startDate?: string;
  endDate?: string;
  deliveryDate?: string;
}

export interface DueQuote {
  projectId: string;
  quoteNo: string;
  status: string;
  /** 보낸 날 YYYY-MM-DD (보냄으로 바꾼 날 · 없으면 견적일) */
  sentDate?: string;
}

/** 작년 행사로 치는 날 — 설치 첫날(납기) › 시작일 */
const eventDateOf = (p: DueProject) => p.deliveryDate ?? p.startDate;

/** 미리 알리는 날 수 — 작년 행사 60일 전 · 견적은 보낸 지 7일 뒤 · 정기 연락은 7일 앞부터 목록에 */
export const ANNUAL_LEAD_DAYS = 60;
export const QUOTE_WAIT_DAYS = 7;
export const DUE_AHEAD_DAYS = 7;

/**
 * 이 발주처에 연락할 때가 됐는가 — 세 가지를 센다.
 *   정기 연락  주기(n개월)를 정했으면 마지막으로 연락한 날 + n개월 (다음 연락일이 더 늦으면 그 날).
 *              날짜만 정했으면 그 날 — 그 날 7일 앞부터 연락했으면 끝난 것으로 본다.
 *   작년 행사  끝난 프로젝트의 행사 날 + 1년의 60일 앞부터 — 그 사이 연락했거나 올해 건이 이미 있으면 뺀다.
 *   견적 답    보낸 견적의 프로젝트가 아직 심사 중이고 보낸 지 7일이 지났는데 그 뒤 받은 연락이 없으면.
 * lastOut / lastIn = 우리가 보낸 · 받은 마지막 연락 날 (메일 · 손 기록).
 */
export function contactDue(input: {
  cadence?: ClientCadence;
  projects: DueProject[];
  quotes: DueQuote[];
  lastOut?: string;
  lastIn?: string;
  today: string;
}): DueItem[] {
  const { cadence, projects, quotes, lastOut, lastIn, today } = input;
  const out: DueItem[] = [];
  const lastAny = [lastOut, lastIn].filter(Boolean).sort().pop();

  // 정기 연락
  if (cadence?.everyMonths) {
    const base = lastOut ? addMonths(lastOut, cadence.everyMonths) : cadence.nextDate ?? today;
    const date = cadence.nextDate && cadence.nextDate > base ? cadence.nextDate : base;
    if (daysBetween(today, date) <= DUE_AHEAD_DAYS) out.push({ reason: "cadence", date, label: cadence.memo || `${cadence.everyMonths}개월마다 연락` });
  } else if (cadence?.nextDate) {
    const done = lastOut && lastOut >= addDays(cadence.nextDate, -DUE_AHEAD_DAYS);
    if (!done && daysBetween(today, cadence.nextDate) <= DUE_AHEAD_DAYS) out.push({ reason: "cadence", date: cadence.nextDate, label: cadence.memo || "연락하기로 한 날" });
  }

  // 작년 이맘때 행사 — 가장 최근 것 하나
  const events = projects
    .filter((p) => p.status === "done" && eventDateOf(p))
    .map((p) => ({ p, d: eventDateOf(p)! }))
    .sort((a, b) => b.d.localeCompare(a.d));
  for (const { p, d } of events) {
    const anniv = addMonths(d, 12);
    const from = addDays(anniv, -ANNUAL_LEAD_DAYS);
    if (today < from || today > addDays(anniv, 14)) continue;
    // 올해 건이 이미 있으면(작년 행사 뒤 120일 안쪽이 아닌, 기념일 ±120일 안의 다른 프로젝트) 됐다
    const thisYear = projects.some((q) => q.id !== p.id && q.status !== "cancelled" && (() => {
      const qd = eventDateOf(q);
      return qd ? Math.abs(daysBetween(anniv, qd)) <= 120 : false;
    })());
    if (thisYear) break;
    if (lastAny && lastAny >= from) break;
    out.push({ reason: "annual", date: from, label: `작년 ${d.slice(5).replace("-", "/")} ${p.name}`, projectId: p.id });
    break;
  }

  // 견적 답 기다림 — 프로젝트마다 가장 늦게 보낸 견적 하나
  const latest = new Map<string, DueQuote>();
  for (const q of quotes) {
    if (q.status !== "sent" || !q.sentDate) continue;
    const prev = latest.get(q.projectId);
    if (!prev || (prev.sentDate ?? "") < q.sentDate) latest.set(q.projectId, q);
  }
  for (const q of latest.values()) {
    const p = projects.find((x) => x.id === q.projectId);
    if (!p || p.status !== "planning") continue;
    const date = addDays(q.sentDate!, QUOTE_WAIT_DAYS);
    if (today < date) continue;
    if (lastIn && lastIn > q.sentDate!) continue;
    out.push({ reason: "quote", date, label: `견적 ${q.quoteNo} 보낸 지 ${daysBetween(q.sentDate!, today)}일 · ${p.name}`, projectId: p.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---- 수주 ----------------------------------------------------------------

/** 수주로 치는 상태 · 놓친 것으로 치는 상태 (심사 중 · 보류는 아직 모름) */
export const WON_STATUSES = new Set(["active", "ongoing", "done"]);
export const LOST_STATUSES = new Set(["cancelled"]);

export function winRate(statuses: string[]): { won: number; lost: number; open: number; rate: number | null } {
  const won = statuses.filter((s) => WON_STATUSES.has(s)).length;
  const lost = statuses.filter((s) => LOST_STATUSES.has(s)).length;
  return { won, lost, open: statuses.length - won - lost, rate: won + lost ? won / (won + lost) : null };
}

// ---- 연락 서식 ------------------------------------------------------------

export interface TemplateFile {
  /** 메일 첨부 조각 저장소의 id (주인 「client-templates」) */
  id: string;
  name: string;
  type: string;
  size: number;
}

export interface ClientTemplate {
  id: string;
  name: string;
  subject: string;
  /** 본문 — {담당자} {발주처} {보내는 사람} 을 바꿔 넣는다 */
  text: string;
  files: TemplateFile[];
  createdAt: number;
  updatedAt?: number;
  updatedBy?: string;
}

export const TEMPLATE_BLOB_OWNER = "client-templates";

/** 서식의 자리 표시를 채운다 */
export function fillTemplate(s: string, v: { contact?: string; client?: string; sender?: string }): string {
  return s
    .replace(/\{담당자\}/g, v.contact?.trim() || "담당자")
    .replace(/\{발주처\}/g, v.client?.trim() || "")
    .replace(/\{보내는 ?사람\}/g, v.sender?.trim() || "");
}
