// ============================================================
//  프로젝트 워크스페이스 — 보기(일정 · 보드 · 달력)가 함께 쓰는 계산 (2026-12-05)
// ------------------------------------------------------------
//  화면은 components/neander/projects/ 에 있다. 여기는 브라우저 없이 시험할 수 있는 것만.
//
//  행사 날짜 = 장비를 쓰는 날과 같은 규칙(equipmentRange) — 납기(설치 첫날)부터 진행 종료일까지.
//  그래야 「일정」 의 날짜 · 「달력」 의 막대 · 장비 겹침이 같은 날을 가리킨다.
//
//  금액(money)은 재무 권한자 화면만 채운다. 비어 있으면 화면이 금액 칸을 그리지 않는다.
// ============================================================
import { addDays } from "@/lib/neander/format";
import {
  EQUIPMENT_KINDS,
  EQUIPMENT_OWNED,
  equipmentByDay,
  equipmentConflicts,
  equipmentRange,
  type EquipmentBlock,
  type EquipmentConflict,
  type EquipmentDay,
  type EquipmentKind,
  type EquipmentProject,
  type ProjectEquipment,
} from "@/lib/neander/finance/equipment";
import type { ProjectStatus } from "@/lib/neander/finance/project";

export type ProjectView3 = "upcoming" | "board" | "calendar" | "week" | "table";
export const PROJECT_VIEW_LABEL: Record<ProjectView3, string> = { upcoming: "일정", board: "보드", calendar: "달력", week: "주", table: "표" };

/** 보기마다 한 줄 — 금액은 재무 권한자만 */
export interface BoardItem {
  id: string;
  code: string;
  name: string;
  client?: string;
  clientId?: string;
  status: ProjectStatus;
  startDate?: string;
  endDate?: string;
  deliveryDate?: string;
  /** 철수하는 날 — 진행 종료일 뒤에 따로 있을 때만. 팀 일정의 「철수」에서 채운다(withTeardown) */
  teardownDate?: string;
  equipment?: ProjectEquipment;
  /** 등록한 시각 (ms) — 일정 「등록순」 */
  createdAt?: number;
  money?: BoardMoney;
}

export interface BoardMoney {
  /** 수입 공급가액 (계약 + 추가 − 차감) */
  revenue: number;
  /** 받은 돈 (부가세 포함) */
  received: number;
  /** 남은 돈 = 미수금 (부가세 포함) */
  unpaid: number;
  /** 실질 이익 · 이익률 */
  profit: number;
  margin: number | null;
}

/** 행사 날짜 — 납기(설치 첫날) ~ 진행 종료일. 날짜가 하나도 없으면 null */
export const itemRange = (p: Pick<BoardItem, "startDate" | "endDate" | "deliveryDate">) => equipmentRange(p);

/**
 * 세팅하는 날 — 납기(설치 첫날)부터 진행 시작 전날까지 (2026-12-23 사용자: 달력에서 세팅과 진행을 구분).
 * 납기가 진행 시작일보다 이를 때만 있다(제천 12/22 세팅 → 12/23 시작). 같은 날 설치하는 행사 · 시작일이
 * 문의 받은 날인 옛 건(시작일이 납기보다 이름)은 세팅 날이 따로 없다 — null.
 */
export function setupRange(p: Pick<BoardItem, "startDate" | "endDate" | "deliveryDate">): { from: string; to: string } | null {
  const r = itemRange(p);
  const st = p.startDate;
  if (!r || !p.deliveryDate || !st || r.from !== p.deliveryDate || !(st > p.deliveryDate) || st > r.to) return null;
  return { from: r.from, to: addDays(st, -1) };
}

type DatesOf = Pick<BoardItem, "startDate" | "endDate" | "deliveryDate" | "teardownDate">;

/**
 * 철수하는 날 — 진행 종료일 다음 날부터 철수일까지 (2026-12-23 사용자: 철수일도 세팅처럼 굵게).
 * 종료일에 바로 철수하는 행사(대부분)는 따로 없다 — null.
 */
export function teardownRange(p: DatesOf): { from: string; to: string } | null {
  const r = itemRange(p);
  if (!r || !p.teardownDate || !(p.teardownDate > r.to)) return null;
  return { from: addDays(r.to, 1), to: p.teardownDate };
}

/** 달력 막대가 덮는 날 — 세팅 첫날부터 철수일까지 (장비 · 일정 묶음은 itemRange 그대로) */
export function barRange(p: DatesOf): { from: string; to: string } | null {
  const r = itemRange(p);
  if (!r) return null;
  const td = teardownRange(p);
  return td ? { from: r.from, to: td.to } : r;
}

/** 철수로 보는 팀 일정 제목 · 진행 종료일에서 이만큼 안의 날만 */
const TEARDOWN_TITLE = /철수/;
const TEARDOWN_MAX_DAYS = 14;

/** 팀 일정에서 철수일을 찾아 붙인다 — 그 프로젝트의 「철수」 일정 중 진행 종료일보다 뒤인 가장 늦은 날 */
export function withTeardown<T extends BoardItem>(items: T[], schedules: { projectId?: string; date: string; title: string }[]): T[] {
  const last = new Map<string, string>();
  for (const s of schedules) {
    if (!s.projectId || typeof s.date !== "string" || !TEARDOWN_TITLE.test(s.title ?? "")) continue;
    if ((last.get(s.projectId) ?? "") < s.date) last.set(s.projectId, s.date);
  }
  return items.map((p) => {
    const d = last.get(p.id);
    const r = itemRange(p);
    if (!d || !r || !(d > r.to) || daysUntil(d, r.to) > TEARDOWN_MAX_DAYS) return p.teardownDate ? { ...p, teardownDate: undefined } : p;
    return p.teardownDate === d ? p : { ...p, teardownDate: d };
  });
}

/** 「세팅 12/22(월) · 진행 12/23(화) ~ 1/30(토) · 철수 1/31(일)」 — 세팅 · 철수가 따로 없으면 rangeLabel 과 같다 */
export function phasedLabel(p: DatesOf): string {
  const r = itemRange(p);
  if (!r) return "";
  const su = setupRange(p);
  const td = teardownRange(p);
  if (!su && !td) return rangeLabel(r);
  const run = { from: su ? addDays(su.to, 1) : r.from, to: r.to };
  return [su && `세팅 ${rangeLabel(su)}`, `진행 ${rangeLabel(run)}`, td && `철수 ${rangeLabel(td)}`].filter(Boolean).join(" · ");
}

const dayMs = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
/** 오늘부터 그날까지 며칠 (지난 날이면 음수) */
export const daysUntil = (ymd: string, today: string): number => Math.round((dayMs(ymd) - dayMs(today)) / 86_400_000);
export const ddayLabel = (n: number): string => (n === 0 ? "오늘" : n > 0 ? `D-${n}` : `D+${-n}`);
/** D-day 의 급한 정도 — 일주일 안 · 3주 안 · 그 뒤 */
export const ddayTone = (n: number): "hot" | "warm" | "cool" => (n <= 7 ? "hot" : n <= 21 ? "warm" : "cool");

const WEEKDAY = "일월화수목금토";
export const weekdayKo = (ymd: string): string => WEEKDAY[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
/** 12/15(화) */
export const mdLabel = (ymd: string): string => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}(${weekdayKo(ymd)})`;
/** 12/14(월) ~ 12/16(수) · 하루면 12/15(화) */
export const rangeLabel = (r: { from: string; to: string }): string => (r.from === r.to ? mdLabel(r.from) : `${mdLabel(r.from)} ~ ${mdLabel(r.to)}`);
export const monthTitle = (ym: string): string => `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;

/** 그 날이 든 주의 일요일 (달력이 일요일부터라 묶음도 맞춘다) */
export const sundayOf = (ymd: string): string => addDays(ymd, -new Date(`${ymd}T00:00:00Z`).getUTCDay());

export interface UpcomingGroup {
  key: string;
  label: string;
  /** 지난 일정 묶음인가 */
  past: boolean;
  /** 등록순 묶음에서는 날짜가 없는 건도 들어와 range 가 null 일 수 있다 */
  items: { item: BoardItem; range: { from: string; to: string } | null }[];
}

/**
 * 「일정」 보기의 묶음 — 앞으로 할 것은 가까운 순(이번 주 · 다음 주 · 이번 달 남은 날 · 달마다),
 * 이미 끝난 것은 그 뒤에 최근 달부터. 날짜가 없는 건은 따로(undated).
 * 진행 중인 행사(오늘이 기간 안)는 「이번 주」 에 든다.
 */
export function upcomingGroups(items: BoardItem[], today: string): { groups: UpcomingGroup[]; undated: BoardItem[] } {
  const thisSun = sundayOf(today);
  const nextSun = addDays(thisSun, 7);
  const afterNext = addDays(thisSun, 14);
  const monthEnd = addDays(`${shiftYm(today.slice(0, 7), 1)}-01`, -1);
  const groups = new Map<string, UpcomingGroup>();
  const undated: BoardItem[] = [];
  const put = (key: string, label: string, past: boolean, item: BoardItem, range: { from: string; to: string }) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, past, items: [] }));
    g.items.push({ item, range });
  };
  for (const item of items) {
    const range = itemRange(item);
    if (!range) {
      undated.push(item);
      continue;
    }
    if (range.to < today) {
      const ym = range.from.slice(0, 7);
      put(`past:${ym}`, `지난 일정 · ${monthTitle(ym)}`, true, item, range);
    } else if (range.from < nextSun) put("week", `이번 주 · ${mdLabel(today)} ~ ${mdLabel(addDays(nextSun, -1))}`, false, item, range);
    else if (range.from < afterNext) put("next", `다음 주 · ${mdLabel(nextSun)} ~ ${mdLabel(addDays(afterNext, -1))}`, false, item, range);
    else if (range.from <= monthEnd) put("month", `${Number(today.slice(5, 7))}월 남은 날`, false, item, range);
    else {
      const ym = range.from.slice(0, 7);
      put(`m:${ym}`, monthTitle(ym), false, item, range);
    }
  }
  const order = (g: UpcomingGroup) => {
    if (g.past) return `9:${String(99999999 - Number(g.key.slice(5).replace("-", ""))).padStart(8, "0")}`;
    if (g.key === "week") return "0";
    if (g.key === "next") return "1";
    if (g.key === "month") return "2";
    return `3:${g.key.slice(2)}`;
  };
  const list = [...groups.values()].sort((a, b) => order(a).localeCompare(order(b)));
  // 날짜순 묶음에는 날짜가 있는 건만 들어온다 (없는 건은 undated)
  const from = (x: UpcomingGroup["items"][number]) => x.range?.from ?? "";
  for (const g of list) g.items.sort((a, b) => (g.past ? from(b).localeCompare(from(a)) : from(a).localeCompare(from(b))) || a.item.name.localeCompare(b.item.name, "ko"));
  return { groups: list, undated };
}

export function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + delta;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** 오늘 이후로 남은 장비 부족 — 가까운 것부터 */
export function shortagesAhead(projects: EquipmentProject[], today: string, blocks: EquipmentBlock[] = []): EquipmentConflict[] {
  return equipmentConflicts(equipmentByDay(projects, blocks)).filter((c) => c.to >= today);
}

/** 이 프로젝트가 장비 부족에 걸렸는가 (오늘 이후) */
export const inShortage = (id: string, shortages: EquipmentConflict[]) => shortages.some((c) => c.users.some((u) => u.id === id));

/** 기간 안에서 종류마다 가장 많이 쓰는 날 (안 쓰면 0 · 날짜 없음) */
export function peakUse(byDay: Map<string, EquipmentDay>, from: string, to: string): Record<EquipmentKind, { used: number; date?: string }> {
  const out = Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k, { used: 0 as number, date: undefined as string | undefined }])) as Record<EquipmentKind, { used: number; date?: string }>;
  for (const [d, day] of byDay) {
    if (d < from || d > to) continue;
    for (const k of EQUIPMENT_KINDS) if (day.used[k] > out[k].used || (day.used[k] === out[k].used && day.used[k] > 0 && d < (out[k].date ?? "9"))) out[k] = { used: day.used[k], date: d };
  }
  return out;
}

export const OWNED = EQUIPMENT_OWNED;

// ---- 달력(주 단위) ------------------------------------------------

/** 그 달을 덮는 주 — 일요일부터 토요일까지, 앞뒤 달 날짜도 채운다 */
export function calendarWeeks(ym: string): string[][] {
  let day = sundayOf(`${ym}-01`);
  const weeks: string[][] = [];
  do {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
    day = addDays(day, 7);
  } while (day.slice(0, 7) === ym);
  return weeks;
}

export interface WeekBar {
  item: BoardItem;
  /** 이 주 안의 첫 칸 · 칸 수 (0 = 일요일) */
  col: number;
  span: number;
  lane: number;
  /** 앞 주에서 이어짐 · 다음 주로 이어짐 */
  fromBefore: boolean;
  toAfter: boolean;
  /** 이 주 막대의 앞쪽 몇 칸이 세팅하는 날인가 (setupRange · 없으면 0) */
  setup: number;
  /** 이 주 막대의 뒤쪽 몇 칸이 철수하는 날인가 (teardownRange · 없으면 0) */
  teardown: number;
}

export type BarSegmentKind = "setup" | "run" | "teardown";
/** 막대를 세팅 · 진행 · 철수 조각으로 — 칸 수가 0 인 조각은 뺀다 */
export function barSegments(b: Pick<WeekBar, "span" | "setup" | "teardown">): { kind: BarSegmentKind; span: number }[] {
  const run = b.span - b.setup - b.teardown;
  return [
    { kind: "setup" as const, span: b.setup },
    { kind: "run" as const, span: run },
    { kind: "teardown" as const, span: b.teardown },
  ].filter((x) => x.span > 0);
}

/** 한 주에 놓을 막대 — 빈 줄에 차례로(시작일 · 긴 것 먼저) */
export function weekBars(week: string[], items: BoardItem[]): { bars: WeekBar[]; lanes: number } {
  const a = week[0];
  // 휴대폰의 「주」 보기는 하루만 넘긴다
  const b = week[week.length - 1];
  const placed = items
    .map((item) => ({ item, range: barRange(item) }))
    .filter((x): x is { item: BoardItem; range: { from: string; to: string } } => !!x.range && x.range.from <= b && x.range.to >= a)
    .sort((x, y) => x.range.from.localeCompare(y.range.from) || y.range.to.localeCompare(x.range.to) || x.item.name.localeCompare(y.item.name, "ko"));
  const laneEnds: string[] = [];
  const bars: WeekBar[] = [];
  for (const { item, range } of placed) {
    const s = range.from < a ? a : range.from;
    const e = range.to > b ? b : range.to;
    let lane = laneEnds.findIndex((end) => end < s);
    if (lane < 0) lane = laneEnds.push(e) - 1;
    else laneEnds[lane] = e;
    const su = setupRange(item);
    const setup = su && su.to >= s ? daysUntil(su.to < e ? su.to : e, s) + 1 : 0;
    const td = teardownRange(item);
    const teardown = td && td.from <= e ? daysUntil(e, td.from > s ? td.from : s) + 1 : 0;
    bars.push({ item, col: daysUntil(s, a), span: daysUntil(e, s) + 1, lane, fromBefore: range.from < a, toAfter: range.to > b, setup, teardown });
  }
  return { bars, lanes: laneEnds.length };
}

// ---- 일정 걸러내기 (기간 · 돈 상태 · 장비) ---------------------------

export type PeriodFilter = "all" | "ahead" | "thisMonth" | "nextMonth" | "3m" | "custom";
export type MoneyFilter = "all" | "toCome" | "late" | "paid" | "quote";
export type EquipFilter = "all" | "any" | EquipmentKind | "short";

export const PERIOD_FILTER_LABEL: Record<PeriodFilter, string> = {
  all: "전체 기간",
  ahead: "지난 일정 빼기",
  thisMonth: "이번 달",
  nextMonth: "다음 달",
  "3m": "앞으로 3개월",
  custom: "직접 고르기",
};
export const MONEY_FILTER_LABEL: Record<MoneyFilter, string> = {
  all: "전체",
  toCome: "미수금 있음 (진행 중)",
  late: "밀린 미수금 있음 (완료)",
  paid: "다 받음",
  quote: "계약 전 (심사 중)",
};

/** 일정 목록 줄 세우기 — 행사 날짜순(이번 주 · 다음 주 · 달마다) 또는 등록순(최근 등록부터 · 등록한 달마다) */
export type ScheduleOrder = "date" | "created";
export const SCHEDULE_ORDER_LABEL: Record<ScheduleOrder, string> = { date: "행사 날짜순", created: "등록순 (최근부터)" };

export interface ScheduleFilter {
  /** 없으면 행사 날짜순 (예전에 기억된 값) */
  order?: ScheduleOrder;
  period: PeriodFilter;
  from?: string;
  to?: string;
  money: MoneyFilter;
  equip: EquipFilter;
}
export const EMPTY_SCHEDULE_FILTER: ScheduleFilter = { period: "all", money: "all", equip: "all" };
export const isFiltering = (f: ScheduleFilter) => f.period !== "all" || f.money !== "all" || f.equip !== "all";

/** 기간 필터의 [처음, 끝] — 전체면 null. 직접 고르기에서 한쪽만 비면 그쪽은 열어 둔다 */
export function periodBounds(f: Pick<ScheduleFilter, "period" | "from" | "to">, today: string): { from: string; to: string } | null {
  const ym = today.slice(0, 7);
  const monthEnd = (m: string) => addDays(`${shiftYm(m, 1)}-01`, -1);
  switch (f.period) {
    case "all":
      return null;
    case "ahead":
      return { from: today, to: "9999-12-31" };
    case "thisMonth":
      return { from: `${ym}-01`, to: monthEnd(ym) };
    case "nextMonth": {
      const n = shiftYm(ym, 1);
      return { from: `${n}-01`, to: monthEnd(n) };
    }
    case "3m":
      return { from: today, to: addDays(today, 91) };
    case "custom": {
      const from = f.from || "0000-01-01";
      const to = f.to || "9999-12-31";
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

/** 받은 돈 · 받을 돈은 진행 중 · 완료만 센다 (위 「받을 돈」 칸과 같은 기준) */
export function moneyMatches(p: Pick<BoardItem, "status" | "money">, f: MoneyFilter): boolean {
  const m = p.money;
  switch (f) {
    case "all":
      return true;
    case "toCome":
      return p.status === "active" && (m?.unpaid ?? 0) > 0;
    case "late":
      return p.status === "done" && (m?.unpaid ?? 0) > 0;
    case "paid":
      return (p.status === "active" || p.status === "done") && (m?.unpaid ?? 0) === 0 && (m?.received ?? 0) > 0;
    case "quote":
      return p.status === "planning";
  }
}

export function equipMatches(p: Pick<BoardItem, "id" | "equipment">, f: EquipFilter, shortages: EquipmentConflict[]): boolean {
  if (f === "all") return true;
  if (f === "short") return inShortage(p.id, shortages);
  if (f === "any") return EQUIPMENT_KINDS.some((k) => (p.equipment?.[k] ?? 0) > 0);
  return (p.equipment?.[f] ?? 0) > 0;
}

/**
 * 일정 목록 걸러내기. 기간은 행사 날짜(납기 ~ 종료)가 기간과 하루라도 겹치면 넣는다.
 * 날짜가 없는 건은 기간 필터와 상관없이 「날짜가 아직 없는 건」 쪽에 남긴다 — 돈 · 장비 필터만 받는다.
 */
export function filterSchedule(items: BoardItem[], f: ScheduleFilter, today: string, shortages: EquipmentConflict[]): BoardItem[] {
  const b = periodBounds(f, today);
  return items.filter((p) => {
    if (!moneyMatches(p, f.money) || !equipMatches(p, f.equip, shortages)) return false;
    if (!b) return true;
    const r = itemRange(p);
    return !r || (r.to >= b.from && r.from <= b.to);
  });
}

const KST_MS = 9 * 3_600_000;
/** 등록한 날 (KST · YYYY-MM-DD) */
export const createdYmd = (ms: number | undefined): string | null => (ms ? new Date(ms + KST_MS).toISOString().slice(0, 10) : null);

/**
 * 등록순 — 최근에 등록한 것부터, 등록한 달마다 묶는다. 날짜가 없는 건도 넣는다(등록순은 행사 날짜와 상관없다).
 * 한꺼번에 옮겨 넣어 등록 시각이 같은 건은 코드 역순(PJ-2612-10 → 09 …)으로. 등록 시각이 없으면 맨 뒤 「등록일 모름」.
 */
export function registeredGroups(items: BoardItem[]): UpcomingGroup[] {
  const sorted = [...items].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.code.localeCompare(a.code));
  const groups = new Map<string, UpcomingGroup>();
  for (const item of sorted) {
    const ymd = createdYmd(item.createdAt);
    const key = ymd ? `c:${ymd.slice(0, 7)}` : "c:none";
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label: ymd ? `${monthTitle(ymd.slice(0, 7))} 등록` : "등록일 모름", past: false, items: [] }));
    g.items.push({ item, range: itemRange(item) });
  }
  return [...groups.values()];
}
