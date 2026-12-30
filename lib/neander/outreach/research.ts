// ============================================================
//  시즌 영업 — 조사 자료 (검색 지수 · 지역축제 · 입찰 · 우리 통계 · 일정 · 법규 · 발송 규칙)
// ------------------------------------------------------------
//  한 자료 = 종류 · 연도 · 조사일. 새 자료는 새 문서로 쌓여 지난 자료를 덮지 않는다.
//  검색 지수의 null 은 0 이 아니라 「자료 없음」 이다 — 어디서도 0 으로 바꾸지 않는다.
// ============================================================
import { isYmd } from "@/lib/neander/clients/model";
import { parseTable, urlIn } from "./model";

export const RESEARCH_KINDS = ["season", "festivals", "bids", "own", "dates", "law", "rules"] as const;
export type ResearchKind = (typeof RESEARCH_KINDS)[number];
export const RESEARCH_LABEL: Record<ResearchKind, string> = {
  season: "월별 검색 지수",
  festivals: "지역축제 월별 분포",
  bids: "입찰 결과",
  own: "우리 수주 통계",
  dates: "일정",
  law: "법규",
  rules: "발송 규칙",
};

export interface SeasonRow {
  topic: string;
  keywords?: string[];
  /** 1~12월. null = 자료 없음 */
  index: (number | null)[];
  yoyPct?: number | null;
  /** 값이 있는 달 수 */
  months?: number;
}
export interface SeasonData { source?: string; url?: string; window?: string; how?: string; rows: SeasonRow[] }
export interface FestivalData { source?: string; url?: string; total?: number; byMonth: number[]; how?: string }
export interface BidData { source?: string; period?: string; count: number; failed?: number; amountWon?: number; note?: string; urls?: string[] }
export interface OwnData {
  source?: string;
  leadWeeksMedian?: number;
  leadSample?: number;
  under2w?: { n: number; cancelled?: number; done?: number; planning?: number };
  over4w?: { n: number; cancelled?: number; done?: number; planning?: number };
  december?: { inquiries: number; won: number };
  note?: string;
}
export interface DateRow {
  id: string;
  name: string;
  start: string;
  end: string;
  confirmed: boolean;
  url?: string;
  confirmedDate?: string;
  confirmedUrl?: string;
  confirmedBy?: string;
}
export interface DatesData { note?: string; rows: DateRow[] }
export interface LawData { source?: string; url?: string; published?: string; facts: string[]; caution?: string }
export interface RuleRow { method: string; use: string; condition?: string; basis?: string }
export interface RulesData { rows: RuleRow[] }

export interface ResearchDataMap {
  season: SeasonData;
  festivals: FestivalData;
  bids: BidData;
  own: OwnData;
  dates: DatesData;
  law: LawData;
  rules: RulesData;
}

export type ResearchDoc = {
  [K in ResearchKind]: {
    id: string;
    kind: K;
    /** 어느 해 계획에 쓰는 자료인가 */
    year: number;
    /** 조사일 */
    surveyedAt: string;
    data: ResearchDataMap[K];
    createdAt: number;
    createdBy?: string;
    updatedAt?: number;
    updatedBy?: string;
  };
}[ResearchKind];

export const researchId = (kind: ResearchKind, year: number, surveyedAt: string) => `${kind}-${year}-${surveyedAt}`;

const str = (v: unknown, max = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
/** 유한한 숫자만. 빈 값 · 글자는 undefined — 0 으로 만들지 않는다 */
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

type Checked<K extends ResearchKind = ResearchKind> = { ok: true; value: ResearchDataMap[K] } | { ok: false; error: string };
const bad = (error: string) => ({ ok: false as const, error });

/** 종류마다 모양을 검사한다. 시드 JSON 의 모양과 화면에서 붙여 넣은 모양을 모두 받는다 */
export function sanitizeResearch(kind: ResearchKind, raw: unknown): Checked {
  const r = obj(raw);
  const meta = { source: str(r.source), url: str(r.url, 500) };
  switch (kind) {
    case "season": {
      const rows: SeasonRow[] = [];
      for (const x of arr(r.rows ?? raw)) {
        const o = obj(x);
        const topic = str(o.topic, 80);
        if (!topic) return bad("주제 이름이 빈 줄이 있습니다.");
        const index = arr(o.index);
        if (index.length !== 12) return bad(`「${topic}」 — 1월부터 12월까지 열두 칸이어야 합니다 (지금 ${index.length}칸).`);
        if (!index.every((v) => v === null || (num(v) !== undefined && (v as number) >= 0))) return bad(`「${topic}」 — 숫자가 아닌 칸이 있습니다. 자료가 없으면 빈칸(null)으로 두세요.`);
        if (rows.some((y) => y.topic === topic)) return bad(`「${topic}」 이 두 번 나옵니다.`);
        rows.push({ topic, keywords: arr(o.keywords).map((k) => str(k, 80)).filter((k): k is string => !!k), index: index as (number | null)[], yoyPct: num(o.yoyPct) ?? null, months: num(o.months) });
      }
      if (!rows.length) return bad("검색 지수 줄이 없습니다.");
      return { ok: true, value: { ...meta, window: str(r.window), how: str(r.how, 2000), rows } };
    }
    case "festivals": {
      const byMonth = arr(r.byMonth);
      if (byMonth.length !== 12 || !byMonth.every((v) => num(v) !== undefined && (v as number) >= 0)) return bad("월별 건수가 열두 칸이어야 합니다.");
      return { ok: true, value: { ...meta, total: num(r.total), byMonth: byMonth as number[], how: str(r.how, 2000) } };
    }
    case "bids": {
      const count = num(r.count);
      if (count === undefined) return bad("입찰 건수(count)가 없습니다.");
      return { ok: true, value: { source: meta.source, period: str(r.period), count, failed: num(r.failed), amountWon: num(r.amountWon), note: str(r.note, 2000), urls: arr(r.urls).map((u) => str(u, 500)).filter((u): u is string => !!u) } };
    }
    case "own": {
      const part = (v: unknown) => {
        const o = obj(v);
        const n = num(o.n);
        return n === undefined ? undefined : { n, cancelled: num(o.cancelled), done: num(o.done), planning: num(o.planning) };
      };
      const d = obj(r.december);
      const inquiries = num(d.inquiries);
      const value: OwnData = {
        source: meta.source,
        leadWeeksMedian: num(r.leadWeeksMedian),
        leadSample: num(r.leadSample),
        under2w: part(r.under2w),
        over4w: part(r.over4w),
        december: inquiries === undefined ? undefined : { inquiries, won: num(d.won) ?? 0 },
        note: str(r.note, 2000),
      };
      if (value.leadWeeksMedian === undefined && !value.under2w && !value.over4w && !value.december) return bad("읽을 수 있는 통계가 없습니다.");
      return { ok: true, value };
    }
    case "dates": {
      const rows: DateRow[] = [];
      for (const [i, x] of arr(r.rows ?? raw).entries()) {
        const o = obj(x);
        const name = str(o.name, 200);
        if (!name || !isYmd(o.start) || (o.end && !isYmd(o.end))) return bad(`${i + 1}째 줄 — 이름과 시작일(YYYY-MM-DD)이 필요합니다.`);
        const end = isYmd(o.end) ? o.end : (o.start as string);
        if (end < (o.start as string)) return bad(`「${name}」 — 끝나는 날이 시작일보다 앞섭니다.`);
        rows.push({
          id: `d${String(i + 1).padStart(2, "0")}`,
          name,
          start: o.start as string,
          end,
          confirmed: o.confirmed === true,
          url: str(o.url, 500),
          confirmedDate: isYmd(o.confirmedDate) ? o.confirmedDate : undefined,
          confirmedUrl: str(o.confirmedUrl, 500),
          confirmedBy: str(o.confirmedBy, 120),
        });
      }
      if (!rows.length) return bad("일정이 없습니다.");
      return { ok: true, value: { note: str(r.note, 2000), rows } };
    }
    case "law": {
      const facts = arr(r.facts).map((f) => str(f, 2000)).filter((f): f is string => !!f);
      if (!facts.length) return bad("법규 내용(facts)이 없습니다.");
      return { ok: true, value: { ...meta, published: str(r.published), facts, caution: str(r.caution, 2000) } };
    }
    case "rules": {
      const rows = arr(r.rows ?? raw).map((x) => {
        const o = obj(x);
        return { method: str(o.method, 200) ?? "", use: str(o.use, 60) ?? "", condition: str(o.condition, 2000), basis: str(o.basis, 2000) };
      });
      if (!rows.length || rows.some((x) => !x.method || !x.use)) return bad("규칙마다 방법과 판단이 필요합니다.");
      return { ok: true, value: { rows } };
    }
  }
}

const NO_DATA = /^(|-|—|null|없음|자료\s*없음|n\/?a)$/i;

/** 표로 붙여 넣을 수 있는 종류와 칸 차례 */
export const TABLE_HELP: Partial<Record<ResearchKind, string>> = {
  season: "주제 · 1월 · 2월 … 12월 (열세 칸, 뒤에 전년비 %를 더 적어도 됩니다). 빈칸은 「자료 없음」 입니다.",
  festivals: "월 · 건수 (1월부터 12월까지 열두 줄)",
  dates: "이름 · 시작일 · 끝나는 날 · 확인 여부(확인 · 미확인) · 주소",
  rules: "방법 · 판단 · 조건 · 근거",
};

/** 붙여 넣은 표 → 종류에 맞는 모양. 머리글 줄은 있어도 된다 */
export function researchFromTable(kind: ResearchKind, raw: string): Checked {
  const rows = parseTable(raw);
  if (!rows.length) return bad("붙여 넣은 표가 비어 있습니다.");
  if (kind === "season") {
    const body = /^(주제|키워드|topic)/i.test(rows[0][0] ?? "") ? rows.slice(1) : rows;
    const out: unknown[] = [];
    for (const r of body) {
      const cells = Array.from({ length: 12 }, (_, i) => r[i + 1] ?? "");
      const index = cells.map((c) => (NO_DATA.test(c.trim()) ? null : Number(c.replace(/,/g, ""))));
      const yoy = (r[13] ?? "").replace(/[%+,\s]/g, "");
      out.push({ topic: r[0], index, yoyPct: yoy && Number.isFinite(Number(yoy)) ? Number(yoy) : null });
    }
    return sanitizeResearch("season", { rows: out });
  }
  if (kind === "festivals") {
    const byMonth: (number | undefined)[] = Array(12).fill(undefined);
    for (const r of rows) {
      const m = Number((r[0] ?? "").replace(/월/, ""));
      const n = (r[1] ?? "").replace(/[,건\s]/g, "");
      if (m >= 1 && m <= 12 && n !== "" && Number.isFinite(Number(n))) byMonth[m - 1] = Number(n);
    }
    return sanitizeResearch("festivals", { byMonth });
  }
  if (kind === "dates") {
    const body = isYmd(rows[0][1]) ? rows : rows.slice(1);
    return sanitizeResearch("dates", { rows: body.map((r) => ({ name: r[0], start: r[1], end: r[2] || r[1], confirmed: /^(확인|확인함|o|y|yes|true)$/i.test((r[3] ?? "").trim()), url: r[4] })) });
  }
  if (kind === "rules") {
    const body = /^방법$/.test(rows[0][0] ?? "") ? rows.slice(1) : rows;
    return sanitizeResearch("rules", { rows: body.map((r) => ({ method: r[0], use: r[1], condition: r[2], basis: r[3] })) });
  }
  return bad("이 종류는 JSON 으로 넣어 주세요.");
}

/** 같은 종류에서 이 해에 쓸 자료 — 조사일이 가장 늦은 것 */
export function pickResearch<K extends ResearchKind>(docs: ResearchDoc[], kind: K, year: number): Extract<ResearchDoc, { kind: K }> | undefined {
  return docs.filter((d) => d.kind === kind && d.year === year).sort((a, b) => b.surveyedAt.localeCompare(a.surveyedAt))[0] as Extract<ResearchDoc, { kind: K }> | undefined;
}

export { urlIn };
