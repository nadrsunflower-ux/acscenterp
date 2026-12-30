// ============================================================
//  시즌 영업 (2026-12-30) — 1년치 제안 발송 계획 · 보낼 곳 · 보낸 기록 · 메일 발송 판정
// ------------------------------------------------------------
//  발주처(lib/neander/clients) 위에 얹는다. 아직 거래가 없는 후보는 따로(neander_outreach_targets)
//  두고, 답이 오거나 견적이 나가면 발주처로 옮긴다.
//
//  가장 중요한 것은 judge() — 받는 주소 하나에 광고 메일을 보내도 되는가를 위에서부터 차례로 본다.
//    1 막음       수신거부 기록 (예외 없음) · 동의를 철회하고 다시 동의하지 않음
//    2 가능       광고 수신 동의(날 · 방법 · 증거)
//    3 막음       진행 중인 거래인데 동의 기록 없음
//    4 확인 필요  돈을 받은 거래가 끝난 지 6개월 이내 — 사람이 두 가지를 체크하면 가능
//    5 막음       나머지 전부 (문의 · 견적만 있던 곳 포함)
//  업무 실수를 줄이는 장치이지 법률 판단이 아니다. 초안을 만들 때와 보낼 때 서버가 다시 부른다.
//
//  ERP 는 캠페인 메일을 스스로 보내지 않는다 — 초안까지만. 「보냄」 은 보낸메일함에서 확인됐을 때만.
// ============================================================
import { addDays, addMonths, daysBetween, isEmail, isYmd, normEmail, normName, type ClientKind, CLIENT_KINDS } from "@/lib/neander/clients/model";

// ---- 캠페인 ---------------------------------------------------

export const PRIORITIES = ["A", "B", "C"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CAMPAIGN_STATUSES = ["planned", "preparing", "sending", "done", "skipped"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  planned: "예정",
  preparing: "준비 중",
  sending: "보내는 중",
  done: "끝",
  skipped: "건너뜀",
};

export const METHODS = ["post", "meet", "form", "mail", "bid"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = { post: "우편", meet: "대면", form: "제휴 창구", mail: "메일", bid: "입찰" };

export interface Campaign {
  /** 문서 id = 코드 (2027-01) */
  id: string;
  code: string;
  year: number;
  no: number;
  priority: Priority;
  status: CampaignStatus;
  season: string;
  /** 1차 · 2차 보내는 날 YYYY-MM-DD */
  send1?: string;
  send2?: string;
  /** 행사 달 YYYY-MM — 다음 해로 넘어갈 수 있다 */
  eventMonths: string[];
  eventWhen?: string;
  audience?: string;
  products?: string;
  subject?: string;
  message?: string;
  showCases?: string;
  startPrice?: string;
  methods: Method[];
  methodNote?: string;
  evidence?: string;
  /** 담당자 (팀원 id) */
  assigneeId?: string;
  /** 연락 서식 id */
  templateId?: string;
  /** 관련 검색 지수 주제 */
  topics?: string[];
  /** 「다음 해로 복사」 로 만든 것이면 원래 코드 */
  copiedFrom?: string;
  createdAt: number;
  createdBy?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export const CAMPAIGN_FIELDS = [
  "priority", "status", "season", "send1", "send2", "eventMonths", "eventWhen", "audience", "products", "subject",
  "message", "showCases", "startPrice", "methods", "methodNote", "evidence", "assigneeId", "templateId", "topics",
] as const;
export type CampaignField = (typeof CAMPAIGN_FIELDS)[number];
export type CampaignPatch = Partial<Pick<Campaign, CampaignField>>;

export const isYm = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const shiftMonth = (ym: string, n: number) => addMonths(`${ym}-01`, n).slice(0, 7);
/** a 부터 b 까지 달 목록 (양 끝 포함) */
export function monthSpan(a: string, b: string): string[] {
  const out: string[] = [];
  for (let m = a; m <= b && out.length < 60; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

const text = (v: unknown, max = 2000): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\r\n?/g, "\n").trim().slice(0, max);
  return s || undefined;
};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => ((list as readonly unknown[]).includes(v) ? (v as T) : undefined);
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** 고칠 칸만 받아 다듬는다. 모르는 칸은 버린다. 비운 칸은 undefined 로 남긴다(서버가 지운다) */
export function sanitizeCampaignPatch(raw: unknown): { ok: true; value: CampaignPatch } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of CAMPAIGN_FIELDS) {
    if (!(k in r)) continue;
    const v = r[k];
    if (k === "priority" || k === "status") {
      const hit = k === "priority" ? oneOf(PRIORITIES, v) : oneOf(CAMPAIGN_STATUSES, v);
      if (!hit) return { ok: false, error: "모르는 우선순위 · 상태입니다." };
      out[k] = hit;
    } else if (k === "send1" || k === "send2") {
      if (v !== undefined && v !== null && v !== "" && !isYmd(v)) return { ok: false, error: "보내는 날은 YYYY-MM-DD 형식이어야 합니다." };
      out[k] = v || undefined;
    } else if (k === "eventMonths") {
      if (!Array.isArray(v) || !v.every(isYm)) return { ok: false, error: "행사 달은 YYYY-MM 형식이어야 합니다." };
      out[k] = uniq(v as string[]).sort().slice(0, 24);
    } else if (k === "methods") {
      out[k] = uniq((Array.isArray(v) ? v : []).map((m) => oneOf(METHODS, m)).filter((m): m is Method => !!m));
    } else if (k === "topics") {
      out[k] = uniq((Array.isArray(v) ? v : []).map((t) => text(t, 80)).filter((t): t is string => !!t)).slice(0, 12);
    } else if (k === "season") {
      const s = text(v, 120);
      if (!s) return { ok: false, error: "캠페인 이름을 적어 주세요." };
      out[k] = s;
    } else out[k] = text(v);
  }
  return { ok: true, value: out as CampaignPatch };
}

const PRIOR_MARK = "[작년 자료] ";

/**
 * 다음 해로 복사 — 보내는 날은 52주 뒤(요일 그대로), 행사 달은 12달 뒤.
 * 근거에는 「작년 자료」 를 붙인다. 보낸 기록은 따로 있는 문서라 따라가지 않는다.
 */
export function copyToNextYear(c: Campaign, now: number, by?: string): Campaign {
  const year = c.year + 1;
  const code = `${year}-${String(c.no).padStart(2, "0")}`;
  const evidence = c.evidence ? (c.evidence.startsWith(PRIOR_MARK) ? c.evidence : PRIOR_MARK + c.evidence) : undefined;
  return {
    ...c,
    id: code,
    code,
    year,
    status: "planned",
    send1: c.send1 ? addDays(c.send1, 364) : undefined,
    send2: c.send2 ? addDays(c.send2, 364) : undefined,
    eventMonths: c.eventMonths.map((m) => shiftMonth(m, 12)),
    evidence,
    copiedFrom: c.code,
    createdAt: now,
    createdBy: by,
    updatedAt: now,
    updatedBy: by,
  };
}

/** 연간 표의 달 칸 — 그 해 1월부터 다음 해 6월까지. 그보다 이르게 보내는 캠페인이 있으면 그 달부터 */
export function planMonths(year: number, campaigns: Pick<Campaign, "send1" | "send2">[]): string[] {
  let from = `${year}-01`;
  for (const c of campaigns) for (const d of [c.send1, c.send2]) if (d && d.slice(0, 7) < from) from = d.slice(0, 7);
  return monthSpan(from, `${year + 1}-06`);
}

// ---- 후보 · 보낼 곳 ----------------------------------------------

/** 맡은 행사 한 건 (입찰 결과 등) */
export interface TargetJob {
  event: string;
  when?: string;
  /** 추정 금액(원) — 재무 권한자에게만 보낸다 */
  budgetWon?: number;
  sources?: string[];
}

export interface Target {
  id: string;
  name: string;
  kind: ClientKind;
  jobs: TargetJob[];
  fit?: string;
  /** 1 = 먼저 */
  rank?: number;
  contact?: string;
  email?: string;
  phone?: string;
  address?: string;
  /** 공식 제휴 창구 주소 */
  formUrl?: string;
  note?: string;
  /** 발주처로 옮겼거나 합쳤으면 그 발주처 */
  clientId?: string;
  createdAt: number;
  createdBy?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export const TARGET_FIELDS = ["name", "kind", "jobs", "fit", "rank", "contact", "email", "phone", "address", "formUrl", "note"] as const;
export type TargetInput = Pick<Target, (typeof TARGET_FIELDS)[number]>;

export function sanitizeJob(raw: unknown): TargetJob | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const src = Array.isArray(r.sources) ? r.sources : [];
  const n = Number(r.budgetWon);
  const job: TargetJob = {
    event: text(r.event, 300) ?? "",
    when: text(r.when, 120),
    budgetWon: r.budgetWon !== undefined && r.budgetWon !== null && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined,
    sources: uniq(src.map((s) => text(s, 500)).filter((s): s is string => !!s)).slice(0, 10),
  };
  if (!job.sources?.length) delete job.sources;
  return job.event || job.when || job.budgetWon || job.sources ? job : null;
}

export function sanitizeTarget(raw: unknown): { ok: true; value: TargetInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const name = text(r.name, 120);
  if (!name) return { ok: false, error: "회사명을 적어 주세요." };
  const email = text(r.email, 200);
  if (email && !isEmail(email)) return { ok: false, error: "메일 주소 형식이 아닙니다." };
  const rank = Math.round(Number(r.rank));
  return {
    ok: true,
    value: {
      name,
      kind: oneOf(CLIENT_KINDS, r.kind) ?? "agency",
      jobs: (Array.isArray(r.jobs) ? r.jobs : []).map(sanitizeJob).filter((j): j is TargetJob => !!j).slice(0, 40),
      fit: text(r.fit, 300),
      rank: Number.isFinite(rank) && rank >= 1 && rank <= 9 ? rank : undefined,
      contact: text(r.contact, 60),
      email: email ? normEmail(email) : undefined,
      phone: text(r.phone, 40),
      address: text(r.address, 200),
      formUrl: text(r.formUrl, 500),
      note: text(r.note, 4000),
    },
  };
}

/** 합치기 — 비어 있는 칸만 채우고, 없던 행사를 더한다. 사람이 적은 값은 덮지 않는다 */
export function mergeTarget(into: TargetInput, add: TargetInput): TargetInput {
  const has = (j: TargetJob) => into.jobs.some((x) => normName(x.event) === normName(j.event) && (x.when ?? "") === (j.when ?? ""));
  const out = { ...into, jobs: [...into.jobs, ...add.jobs.filter((j) => !has(j))] };
  for (const k of ["fit", "rank", "contact", "email", "phone", "address", "formUrl", "note"] as const) {
    if (out[k] === undefined && add[k] !== undefined) Object.assign(out, { [k]: add[k] });
  }
  return out;
}

/** 「1억 2,000만」 · 「3.6억원」 · 「136,363,636」 → 원. 못 읽으면 undefined */
export function parseWon(raw: string): number | undefined {
  const s = raw.replace(/[,\s원₩]|약|추정/g, "");
  if (!s) return undefined;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const m = /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)(천만|백만|만))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return undefined;
  const unit = { 천만: 10_000_000, 백만: 1_000_000, 만: 10_000 };
  return Math.round(Number(m[1] ?? 0) * 100_000_000 + (m[2] ? Number(m[2]) * unit[m[3] as keyof typeof unit] : 0));
}

/** 붙여 넣은 표(엑셀 = 탭 · CSV = 쉼표)를 칸으로 — 따옴표 안의 줄바꿈 · 쉼표를 지킨다 */
export function parseTable(raw: string): string[][] {
  const src = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sep = src.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some(Boolean));
}

const PASTE_COLS: { key: "name" | "event" | "when" | "budget" | "source"; re: RegExp }[] = [
  { key: "name", re: /회사|업체|대행사|사명|이름/ },
  { key: "event", re: /행사|사업|용역|공고/ },
  { key: "when", re: /시기|일정|기간|날짜/ },
  { key: "budget", re: /금액|예산|추정/ },
  { key: "source", re: /출처|주소|링크|url/i },
];

export interface PastedTarget {
  input: TargetInput;
  /** 금액 칸을 못 읽었을 때의 원래 글자 */
  badBudget?: string;
}

/** 후보 표 — 머리글이 있으면 그 차례로, 없으면 회사명 · 맡은 행사 · 시기 · 금액 · 출처 차례 */
export function parseTargets(raw: string): PastedTarget[] {
  const rows = parseTable(raw);
  if (!rows.length) return [];
  let order: Partial<Record<(typeof PASTE_COLS)[number]["key"], number>> = { name: 0, event: 1, when: 2, budget: 3, source: 4 };
  const head = rows[0];
  // 첫 줄에 회사 이름이 적힌 것과 머리글을 가른다 — 「회사명」 처럼 짧은 낱말 둘 이상이 맞아야 머리글
  const hits = PASTE_COLS.map((c) => ({ key: c.key, at: head.findIndex((h) => h.length <= 12 && c.re.test(h)) })).filter((h) => h.at >= 0);
  const isHead = /^(회사명?|업체명?|대행사명?|사명|이름)$/.test(head[hits.find((h) => h.key === "name")?.at ?? -1]?.replace(/\s/g, "") ?? "");
  if (isHead) order = Object.fromEntries(hits.map((h) => [h.key, h.at]));
  const at = (r: string[], k: keyof typeof order) => (order[k] === undefined ? "" : r[order[k]!] ?? "");
  const out: PastedTarget[] = [];
  for (const r of isHead ? rows.slice(1) : rows) {
    const budgetText = at(r, "budget");
    const budgetWon = parseWon(budgetText);
    const checked = sanitizeTarget({
      name: at(r, "name"),
      jobs: [{ event: at(r, "event"), when: at(r, "when"), budgetWon, sources: at(r, "source").split(/\n+/) }],
    });
    if (checked.ok) out.push({ input: checked.value, badBudget: budgetText && budgetWon === undefined ? budgetText : undefined });
  }
  return out;
}

/** 이름이 같은 곳 찾기 — 법인 표기 · 띄어쓰기를 떼고 견준다 */
export function findSameName<T extends { name: string; aliases?: string[] }>(name: string, list: T[]): T | undefined {
  const n = normName(name);
  if (!n) return undefined;
  return list.find((x) => [x.name, ...(x.aliases ?? [])].some((a) => normName(a) === n));
}

/** 출처 글자에서 열 수 있는 주소만 */
export const urlIn = (s: string | undefined | null): string | undefined => /https?:\/\/[^\s)]+/.exec(s ?? "")?.[0];

// ---- 보낸 기록 ---------------------------------------------------

export const SEND_STATUSES = ["planned", "sent", "reply", "quote", "won", "rejected", "refused"] as const;
export type SendStatus = (typeof SEND_STATUSES)[number];
export const SEND_STATUS_LABEL: Record<SendStatus, string> = {
  planned: "보낼 예정",
  sent: "보냄",
  reply: "답장",
  quote: "견적",
  won: "수주",
  rejected: "거절",
  refused: "수신거부",
};

export interface SendRecord {
  id: string;
  campaignId: string;
  /** 받는 곳 — 후보(targetId) 또는 발주처(clientId). 후보를 발주처로 옮기면 둘 다 있다 */
  targetId?: string;
  clientId?: string;
  step: 1 | 2;
  method: Method;
  status: SendStatus;
  /** 보낸 날 YYYY-MM-DD */
  sentDate?: string;
  /** 답 · 견적 · 수주가 처음 확인된 날 — 뒤로 되돌리면 지운다 */
  repliedDate?: string;
  quotedDate?: string;
  wonDate?: string;
  assigneeId?: string;
  memo?: string;
  projectId?: string;
  /** 만든 메일 초안 — 만들었다고 「보냄」 이 아니다 */
  draft?: { acct: string; id: string; address: string; subject: string; at: number; by: string };
  /** 보낸메일함에서 확인된 메일 */
  mail?: { address: string; at: number };
  createdAt: number;
  createdBy?: string;
  updatedAt?: number;
  updatedBy?: string;
}

/** 받는 곳의 열쇠 — 발주처로 옮긴 후보는 발주처로 친다 */
export const placeKey = (x: { clientId?: string; targetId?: string }) => (x.clientId ? `c:${x.clientId}` : `t:${x.targetId ?? ""}`);

/** 실제로 나간 기록인가 */
export const wasSent = (s: Pick<SendRecord, "status">) => s.status !== "planned";

/**
 * 상태를 바꿀 때의 칸들. 메일은 보낸메일함에서 확인되기 전에는 「보낼 예정」 에서 움직일 수 없다.
 * confirmed = 서버가 보낸메일함에서 찾았을 때.
 */
export function applyStatus(
  s: SendRecord,
  next: SendStatus,
  opts: { today: string; date?: string; confirmed?: boolean },
): { ok: true; value: SendRecord } | { ok: false; error: string } {
  if (s.method === "mail" && s.status === "planned" && next !== "planned" && !opts.confirmed) {
    return { ok: false, error: "메일은 보낸메일함에서 확인되면 저절로 「보냄」 이 됩니다. 메일 화면에서 보낸 뒤 「보낸 메일 확인」 을 눌러 주세요." };
  }
  if (s.mail && next === "planned") return { ok: false, error: "보낸메일함에서 확인된 메일은 「보낼 예정」 으로 되돌릴 수 없습니다." };
  const day = opts.date ?? opts.today;
  if (!isYmd(day) || day > opts.today) return { ok: false, error: "날짜는 오늘이거나 지난 날이어야 합니다." };
  const out: SendRecord = { ...s, status: next };
  if (next === "planned") {
    delete out.sentDate;
    delete out.repliedDate;
    delete out.quotedDate;
    delete out.wonDate;
    return { ok: true, value: out };
  }
  // 처음 나갈 때만 보낸 날을 적는다 — 답장으로 바로 바꿔도 보낸 날이 빈 채로 남지 않게
  out.sentDate = s.sentDate ?? day;
  const rank = { sent: 0, reply: 1, quote: 2, won: 3 }[next as "sent" | "reply" | "quote" | "won"];
  if (rank !== undefined) {
    out.repliedDate = rank >= 1 ? s.repliedDate ?? day : undefined;
    out.quotedDate = rank >= 2 ? s.quotedDate ?? day : undefined;
    out.wonDate = rank >= 3 ? s.wonDate ?? day : undefined;
  } else if (next === "rejected") {
    // 거절도 답이다. 견적까지 갔던 것은 그대로 남긴다
    out.repliedDate = s.repliedDate ?? day;
    out.wonDate = undefined;
  }
  return { ok: true, value: out };
}

export interface CampaignStats {
  planned: number;
  sent: number;
  reply: number;
  quote: number;
  won: number;
  rejected: number;
  refused: number;
  /** 표본이 10곳 이상일 때만 비율을 보인다 */
  showRate: boolean;
}
export const RATE_MIN_SAMPLE = 10;

/** 캠페인 성과 — 곳 단위로 센다(1차 · 2차를 보낸 한 곳은 하나) */
export function campaignStats(sends: SendRecord[]): CampaignStats {
  const by = new Map<string, SendRecord[]>();
  for (const s of sends) by.set(placeKey(s), [...(by.get(placeKey(s)) ?? []), s]);
  const count = (f: (s: SendRecord) => boolean) => [...by.values()].filter((l) => l.some(f)).length;
  const sent = count(wasSent);
  return {
    planned: [...by.values()].filter((l) => !l.some(wasSent)).length,
    sent,
    reply: count((s) => !!s.repliedDate),
    quote: count((s) => !!s.quotedDate),
    won: count((s) => !!s.wonDate),
    rejected: count((s) => s.status === "rejected"),
    refused: count((s) => s.status === "refused"),
    showRate: sent >= RATE_MIN_SAMPLE,
  };
}

// ---- 할 일 ---------------------------------------------------------

export const TODO_AHEAD_DAYS = 14;
/** 2차 날짜가 없거나 1차를 늦게 보냈으면 1차 뒤 이만큼 */
export const FOLLOW_UP_DAYS = 14;
export const DUPLICATE_DAYS = 30;

const closed = (c: Pick<Campaign, "status">) => c.status === "done" || c.status === "skipped";

export interface CampaignDue {
  campaign: Campaign;
  date: string;
  late: boolean;
  /** 아직 안 보낸 곳 (0 이면 아직 고르지 않음) */
  waiting: number;
  sent: number;
}

/** 오늘부터 ahead 일 안에 1차를 보낼 캠페인 + 날짜가 지났는데 안 보낸 캠페인 */
export function campaignsDue(campaigns: Campaign[], sends: SendRecord[], today: string, ahead = TODO_AHEAD_DAYS): CampaignDue[] {
  const out: CampaignDue[] = [];
  for (const c of campaigns) {
    if (closed(c) || !c.send1 || daysBetween(today, c.send1) > ahead) continue;
    const firsts = sends.filter((s) => s.campaignId === c.id && s.step === 1);
    const waiting = firsts.filter((s) => !wasSent(s)).length;
    const sent = firsts.length - waiting;
    if (sent > 0 && waiting === 0) continue;
    out.push({ campaign: c, date: c.send1, late: c.send1 < today, waiting, sent });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.campaign.priority.localeCompare(b.campaign.priority));
}

export interface FollowUp {
  campaign: Campaign;
  first: SendRecord;
  /** 이미 만들어 둔 2차 기록 (아직 안 보냄) */
  second?: SendRecord;
  date: string;
}

/**
 * 2차 연락할 곳 — 1차를 보냈고 답이 없는 곳만. 2차까지 보냈으면 더 권하지 않는다.
 * answered = 상태는 안 바꿨지만 답장 메일이 들어온 기록 id · stopped = 수신거부한 곳.
 */
export function followUps(
  campaigns: Campaign[],
  sends: SendRecord[],
  today: string,
  opts: { answered?: Set<string>; stopped?: Set<string>; ahead?: number } = {},
): FollowUp[] {
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const out: FollowUp[] = [];
  for (const first of sends) {
    if (first.step !== 1 || first.status !== "sent" || !first.sentDate) continue;
    const c = byId.get(first.campaignId);
    if (!c || closed(c)) continue;
    const key = placeKey(first);
    if (opts.answered?.has(first.id) || opts.stopped?.has(key)) continue;
    const same = sends.filter((s) => s.campaignId === c.id && s.id !== first.id && placeKey(s) === key);
    // 같은 곳의 다른 기록에서 답 · 거절 · 수신거부가 있었거나 2차가 이미 나갔으면 끝
    if (same.some(wasSent)) continue;
    const date = c.send2 && c.send2 > first.sentDate ? c.send2 : addDays(first.sentDate, FOLLOW_UP_DAYS);
    if (daysBetween(today, date) > (opts.ahead ?? TODO_AHEAD_DAYS)) continue;
    out.push({ campaign: c, first, second: same.find((s) => s.step === 2), date });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** 이 기록이 나가는(나간) 날 — 아직이면 캠페인의 1차 · 2차 날 */
export const sendDay = (s: SendRecord, c: Campaign | undefined) => s.sentDate ?? (s.step === 1 ? c?.send1 : c?.send2);

export interface NearSend {
  send: SendRecord;
  campaign: Campaign;
  date: string;
  days: number;
}

/** 같은 곳에 30일 안에 나가는 다른 캠페인의 기록 — 한 캠페인의 1차 · 2차는 계획된 것이라 뺀다 */
export function nearSends(key: string, date: string | undefined, campaignId: string, sends: SendRecord[], campaigns: Map<string, Campaign>): NearSend[] {
  if (!date) return [];
  const out: NearSend[] = [];
  for (const s of sends) {
    if (s.campaignId === campaignId || placeKey(s) !== key) continue;
    const c = campaigns.get(s.campaignId);
    const d = sendDay(s, c);
    if (!c || !d || (c.status === "skipped" && !wasSent(s))) continue;
    const days = Math.abs(daysBetween(d, date));
    if (days <= DUPLICATE_DAYS) out.push({ send: s, campaign: c, date: d, days });
  }
  return out.sort((a, b) => a.days - b.days);
}

// ---- 거래 (프로젝트에서 그때그때 계산 — 명단으로 저장하지 않는다) ------------

export const TRADE_MONTHS = 6;

export interface TradeProject {
  id: string;
  code: string;
  name: string;
  status: string;
  endDate?: string;
  /** 돈을 받은 기록이 있는가 (입금 회차 · 추가 매출 · 원장 수입) */
  paid: boolean;
  /** 계약금액이 있는가 — 무상 제공은 거래가 아니다 */
  priced: boolean;
}

export type TradeState =
  | { kind: "running"; project: TradeProject }
  | { kind: "ended"; project: TradeProject; end: string; until: string }
  | { kind: "need-paid"; project: TradeProject; end: string; until: string }
  | { kind: "need-end"; project: TradeProject }
  | { kind: "expired"; project: TradeProject; end: string; until: string }
  | { kind: "none" };

/** 거래가 끝난 뒤 메일 가능 기한 — 10/31 에 끝났으면 4/30 까지 */
export const tradeUntil = (end: string) => addMonths(end, TRADE_MONTHS);

/** 이 프로젝트 하나의 거래 상태 */
export function tradeOf(p: TradeProject, today: string): TradeState {
  if (p.status === "active" || p.status === "ongoing") return { kind: "running", project: p };
  // 심사 중 · 보류라도 선금을 받았으면 진행 중인 거래다
  if (p.status === "planning" || p.status === "hold") return p.paid ? { kind: "running", project: p } : { kind: "none" };
  if (p.status !== "done" || (!p.paid && !p.priced)) return { kind: "none" };
  if (!p.endDate) return { kind: "need-end", project: p };
  if (p.endDate > today) return { kind: "running", project: p };
  const base = { project: p, end: p.endDate, until: tradeUntil(p.endDate) };
  if (today > base.until) return { kind: "expired", ...base };
  return { kind: p.paid ? "ended" : "need-paid", ...base };
}

const TRADE_ORDER: TradeState["kind"][] = ["running", "ended", "need-paid", "need-end", "expired", "none"];

/** 한 곳의 거래 — 진행 중이 하나라도 있으면 진행 중, 아니면 기한이 가장 늦은 것 */
export function tradeStateOf(projects: TradeProject[], today: string): TradeState {
  const until = (t: TradeState) => ("until" in t ? t.until : "");
  return (
    projects
      .map((p) => tradeOf(p, today))
      .sort((a, b) => TRADE_ORDER.indexOf(a.kind) - TRADE_ORDER.indexOf(b.kind) || until(b).localeCompare(until(a)))[0] ?? { kind: "none" }
  );
}

// ---- 수신 동의 · 거부 (쌓기만 한다 — 지우거나 덮어쓰지 않는다) ------------------

export const CONSENT_KINDS = ["consent", "reconfirm", "withdraw", "refuse", "trade-check", "notice"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];
export const CONSENT_KIND_LABEL: Record<ConsentKind, string> = {
  consent: "광고 수신 동의",
  reconfirm: "동의 재확인",
  withdraw: "동의 철회",
  refuse: "수신거부",
  "trade-check": "거래처 확인",
  notice: "처리 결과 알림",
};

export interface ConsentEvent {
  id: string;
  address: string;
  kind: ConsentKind;
  /** 그 일이 있었던 날 YYYY-MM-DD */
  date: string;
  /** 적은 시각 */
  at: number;
  /** 적은 사람 · 수신거부 링크면 없음 */
  by?: string;
  /** 방법 — 「명함 받으며 물어봄」 · 「사이트 자료 신청」 · 「수신거부 링크」 */
  via?: string;
  /** 증거 — 메일 · 사진 · 신청서 위치 */
  evidence?: string;
  /** 거래처 확인 — 캠페인마다(상품이 다르다) · 근거가 된 프로젝트 */
  campaignId?: string;
  projectId?: string;
  directContact?: boolean;
  sameGoods?: boolean;
  sendId?: string;
  /** 처리 결과 알림이 가리키는 기록 */
  refId?: string;
}

/** 사람이 손으로 적는 기록 (거래처 확인 · 알림 포함) */
export function sanitizeConsent(raw: unknown, today: string): { ok: true; value: Omit<ConsentEvent, "id" | "at" | "by"> } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const address = normEmail(typeof r.address === "string" ? r.address : "");
  if (!isEmail(address)) return { ok: false, error: "메일 주소가 올바르지 않습니다." };
  const kind = oneOf(CONSENT_KINDS, r.kind);
  if (!kind) return { ok: false, error: "모르는 기록 종류입니다." };
  const date = r.date === undefined || r.date === "" ? undefined : r.date;
  if (date !== undefined && !isYmd(date)) return { ok: false, error: "날짜는 YYYY-MM-DD 형식이어야 합니다." };
  if (typeof date === "string" && date > today) return { ok: false, error: "앞날은 적을 수 없습니다." };
  const via = text(r.via, 200);
  const evidence = text(r.evidence, 1000);
  if ((kind === "consent" || kind === "reconfirm") && (!date || !via || !evidence)) {
    return { ok: false, error: "동의한 날 · 방법 · 증거를 모두 적어야 합니다. 동의를 받았다는 사실은 보내는 쪽이 증명해야 합니다." };
  }
  const out: Omit<ConsentEvent, "id" | "at" | "by"> = { address, kind, date: (date as string) ?? today, via, evidence };
  if (kind === "trade-check") {
    out.campaignId = text(r.campaignId, 40);
    out.projectId = text(r.projectId, 60);
    if (!out.campaignId || !out.projectId) return { ok: false, error: "어느 캠페인 · 어느 거래인지가 필요합니다." };
    out.directContact = r.directContact === true;
    out.sameGoods = r.sameGoods === true;
  }
  if (kind === "notice") {
    out.refId = text(r.refId, 60);
    if (!out.refId) return { ok: false, error: "어느 기록의 처리 결과인지가 필요합니다." };
  }
  return { ok: true, value: out };
}

export const CONSENT_RENEW_MONTHS = 24;
/** 재확인을 할 일로 띄우는 앞선 날 수 */
export const CONSENT_RENEW_AHEAD = 60;
export const NOTICE_DAYS = 14;

// ---- 발송 판정 -------------------------------------------------------

export type VerdictLevel = "allow" | "check" | "block";
export type VerdictCode = "refused" | "withdrawn" | "consent" | "running" | "trade-ok" | "trade-check" | "need-paid" | "need-end" | "none";
export const VERDICT_LABEL: Record<VerdictLevel, string> = { allow: "메일 가능", check: "확인 필요", block: "메일 막음" };
/** 「확인 필요」 가운데 무엇을 확인하는가 */
export const VERDICT_SHORT: Partial<Record<VerdictCode, string>> = { "need-end": "종료일 확인", "need-paid": "입금 확인" };

export interface Verdict {
  level: VerdictLevel;
  code: VerdictCode;
  reason: string;
  /** 거래 종료 6개월 기한 */
  until?: string;
  projectId?: string;
  projectCode?: string;
  /** 동의 재확인 기한 */
  renewBy?: string;
  checkedBy?: string;
  checkedDate?: string;
}

const INSTEAD = "우편 · 대면 · 제휴 창구로 보내 주세요.";
const latest = (list: ConsentEvent[]) => [...list].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)[0];

/**
 * 이 주소에 이 캠페인의 광고 메일을 보내도 되는가. events 는 이 주소의 기록만.
 * campaignId 가 없으면(명단 화면) 거래처 확인은 캠페인마다라 「확인 필요」 로 남는다.
 */
export function judge(input: { events: ConsentEvent[]; trade: TradeState; today: string; campaignId?: string }): Verdict {
  const { events, trade, today, campaignId } = input;

  // 1. 수신거부 — 예외 없음
  const refuse = latest(events.filter((e) => e.kind === "refuse"));
  if (refuse) return { level: "block", code: "refused", reason: `${refuse.date} 수신거부 — 모든 캠페인 메일을 막습니다.` };

  // 동의 · 철회는 나중 것이 이긴다. 철회한 뒤 다시 동의하지 않았으면 거래가 있어도 보내지 않는다
  const consent = latest(events.filter((e) => e.kind === "consent" || e.kind === "reconfirm" || e.kind === "withdraw"));
  if (consent?.kind === "withdraw") return { level: "block", code: "withdrawn", reason: `${consent.date} 동의를 철회했습니다. ${INSTEAD}` };

  // 2. 동의
  if (consent) {
    const renewBy = addMonths(consent.date, CONSENT_RENEW_MONTHS);
    const late = today > renewBy ? " 2년이 지났으니 동의를 다시 확인해 주세요." : "";
    return { level: "allow", code: "consent", reason: `${consent.date} 광고 수신 동의 (${consent.via}).${late}`, renewBy };
  }

  // 3. 진행 중인 거래
  if (trade.kind === "running") {
    return { level: "block", code: "running", reason: `진행 중인 거래(${trade.project.code})가 있고 동의 기록이 없습니다. 거래가 끝나지 않은 동안에는 동의가 있어야 합니다. ${INSTEAD}`, projectId: trade.project.id, projectCode: trade.project.code };
  }

  // 4. 거래가 끝난 지 6개월 이내
  if (trade.kind === "ended") {
    const base = { until: trade.until, projectId: trade.project.id, projectCode: trade.project.code };
    const check = campaignId ? latest(events.filter((e) => e.kind === "trade-check" && e.campaignId === campaignId && e.projectId === trade.project.id)) : undefined;
    if (check?.directContact && check.sameGoods) {
      return { level: "allow", code: "trade-ok", reason: `거래(${trade.project.code})가 ${trade.end}에 끝나 ${trade.until}까지 가능 — 직접 받은 연락처 · 같은 종류 상품 확인함.`, checkedBy: check.by, checkedDate: check.date, ...base };
    }
    return { level: "check", code: "trade-check", reason: `거래(${trade.project.code})가 ${trade.end}에 끝났습니다. ${trade.until}까지, 거래하며 직접 받은 연락처이고 같은 종류의 상품일 때만 가능합니다.`, ...base };
  }
  if (trade.kind === "need-paid") {
    return { level: "check", code: "need-paid", reason: `거래(${trade.project.code})가 ${trade.end}에 끝났지만 입금 기록이 없습니다. 프로젝트에 입금을 적으면 ${trade.until}까지 확인할 수 있습니다.`, until: trade.until, projectId: trade.project.id, projectCode: trade.project.code };
  }
  if (trade.kind === "need-end") {
    return { level: "check", code: "need-end", reason: `끝난 거래(${trade.project.code})의 종료일이 비어 있습니다. 프로젝트에 진행 종료일을 적어 주세요.`, projectId: trade.project.id, projectCode: trade.project.code };
  }

  // 5. 나머지
  if (trade.kind === "expired") return { level: "block", code: "none", reason: `마지막 거래(${trade.project.code})가 끝난 지 6개월이 지났습니다(${trade.until}까지였음). ${INSTEAD}` };
  return { level: "block", code: "none", reason: `동의 기록도 돈을 받은 거래도 없습니다. 문의 · 견적만 있던 곳도 보낼 수 없습니다. ${INSTEAD}` };
}

export interface ConsentTodo {
  kind: "notice" | "renew";
  event: ConsentEvent;
  due: string;
}

/** 14일 안에 처리 결과를 알릴 것 · 2년이 가까운 동의 */
export function consentTodos(events: ConsentEvent[], today: string): ConsentTodo[] {
  const noticed = new Set(events.filter((e) => e.kind === "notice").map((e) => e.refId));
  const out: ConsentTodo[] = [];
  const by = new Map<string, ConsentEvent[]>();
  for (const e of events) {
    by.set(e.address, [...(by.get(e.address) ?? []), e]);
    if ((e.kind === "refuse" || e.kind === "withdraw" || e.kind === "consent") && !noticed.has(e.id)) out.push({ kind: "notice", event: e, due: addDays(e.date, NOTICE_DAYS) });
  }
  for (const list of by.values()) {
    if (list.some((e) => e.kind === "refuse")) continue;
    const last = latest(list.filter((e) => e.kind === "consent" || e.kind === "reconfirm" || e.kind === "withdraw"));
    if (!last || last.kind === "withdraw") continue;
    const due = addMonths(last.date, CONSENT_RENEW_MONTHS);
    if (daysBetween(today, due) <= CONSENT_RENEW_AHEAD) out.push({ kind: "renew", event: last, due });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// ---- 광고 메일 표시 --------------------------------------------------------

export const AD_MARK = "(광고)";
/** 제목 맨 앞에 (광고) — 이미 있으면 그대로 */
export const withAdMark = (subject: string) => (hasAdMark(subject) ? subject.trim() : `${AD_MARK} ${subject.trim()}`.trim());
/** 제목이 정확히 「(광고)」 로 시작하는가 — 「(광 고)」 · 「[광고]」 처럼 바꿔 쓴 것은 인정하지 않는다 */
export const hasAdMark = (subject: string | undefined) => (subject ?? "").trim().startsWith(AD_MARK);

export const UNSUBSCRIBE_PATH = "/neander/unsubscribe/";
const TOKEN_IN_BODY = /\/neander\/unsubscribe\/([\w-]{30,60})/g;
/** 본문에 든 수신거부 토큰들 */
export const tokensIn = (body: string | undefined): string[] => uniq([...(body ?? "").matchAll(TOKEN_IN_BODY)].map((m) => m[1]));

export interface Sender {
  name: string;
  email: string;
  phone: string;
  address: string;
}

/** 본문 끝에 붙는 보낸 곳 정보와 수신거부 안내 (한글 · 영문) */
export function adFooter(sender: Sender, url: string): { text: string; html: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const info = [sender.name, `메일 ${sender.email}`, `전화 ${sender.phone}`, `주소 ${sender.address}`];
  const ko = "이런 안내 메일을 더 받고 싶지 않으시면 아래 주소에서 수신거부를 눌러 주세요. 로그인은 필요 없습니다.";
  const en = "If you no longer wish to receive these emails, click the link below to unsubscribe. No login required.";
  return {
    text: `\n\n--------------------\n${info.join("\n")}\n\n${ko}\n${en}\n수신거부 / Unsubscribe: ${url}\n`,
    html:
      `<br><br><hr><div style="font-size:13px;color:#555;line-height:1.6">${info.map(esc).join("<br>")}<br><br>${esc(ko)}<br>${esc(en)}<br>` +
      `<a href="${esc(url)}">수신거부 / Unsubscribe: ${esc(url)}</a></div>`,
  };
}

/** 화면에 보일 가린 주소 — 「h•••@v•••」. 누구인지 드러나지 않게 */
export const maskEmail = (email: string) => {
  const [a = "", b = ""] = email.split("@");
  return `${a.slice(0, 1)}•••@${b.slice(0, 1)}•••`;
};

// ---- 우편 링크 -----------------------------------------------------------------

export const DEFAULT_POST_BASE = "https://neander.co.kr/services";

export function sanitizeBaseUrl(raw: unknown): string | null {
  try {
    const u = new URL(String(raw ?? "").trim());
    return u.protocol === "https:" && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

export function postLink(base: string, code: string): string {
  const u = new URL(base);
  u.searchParams.set("utm_source", "dm");
  u.searchParams.set("utm_medium", "post");
  u.searchParams.set("utm_campaign", code);
  return u.toString();
}

export interface OutreachSettings {
  postBase: string;
  sender: Partial<Sender>;
}

export interface CheckItem {
  id: string;
  year: number;
  key: string;
  text: string;
  due?: string;
  done: boolean;
  doneAt?: number;
  doneBy?: string;
  createdAt: number;
  updatedAt?: number;
  updatedBy?: string;
}
