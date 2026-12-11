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
  equipment?: ProjectEquipment;
  /** 아직 안 끝낸 할 일 수 */
  todosLeft: number;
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
  items: { item: BoardItem; range: { from: string; to: string } }[];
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
  for (const g of list) g.items.sort((a, b) => (g.past ? b.range.from.localeCompare(a.range.from) : a.range.from.localeCompare(b.range.from)) || a.item.name.localeCompare(b.item.name, "ko"));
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
}

/** 한 주에 놓을 막대 — 빈 줄에 차례로(시작일 · 긴 것 먼저) */
export function weekBars(week: string[], items: BoardItem[]): { bars: WeekBar[]; lanes: number } {
  const a = week[0];
  const b = week[6];
  const placed = items
    .map((item) => ({ item, range: itemRange(item) }))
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
    bars.push({ item, col: daysUntil(s, a), span: daysUntil(e, s) + 1, lane, fromBefore: range.from < a, toAfter: range.to > b });
  }
  return { bars, lanes: laneEnds.length };
}
