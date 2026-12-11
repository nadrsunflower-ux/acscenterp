// ============================================================
//  프로젝트 「주」 보기 — 시간 칸에 팀 일정을 놓는 계산 (2026-12-11)
// ------------------------------------------------------------
//  화면은 components/neander/projects/WeekView.tsx. 여기는 브라우저 없이 시험할 수 있는 것만.
//  일정 = 팀 일정(neander_schedules · lib/neander/types.ts Schedule). 시간이 있는 일정은 시간 칸에,
//  없는 일정은 맨 위 「하루 종일」 줄에. 겹치는 일정은 옆으로 나눠 선다(구글 캘린더처럼).
// ============================================================
import { hmToMin } from "@/lib/neander/finance/equipment";
import type { Schedule } from "@/lib/neander/types";

export type WeekSchedule = Pick<Schedule, "id" | "date" | "title" | "startTime" | "endTime" | "targetIds" | "guests" | "projectId" | "equipment" | "content">;

/** 시간 칸에 놓을 분 — 시작이 없으면 null(하루 종일). 끝이 없거나 시작보다 이르면 한 시간 */
export function slotOf(s: Pick<Schedule, "startTime" | "endTime">): { from: number; to: number } | null {
  const from = hmToMin(s.startTime);
  if (from === null) return null;
  const end = hmToMin(s.endTime);
  return { from, to: end !== null && end > from ? end : Math.min(1440, from + 60) };
}

export interface PlacedSlot<T> {
  item: T;
  from: number;
  to: number;
  /** 겹친 묶음 안에서 몇째 칸 · 모두 몇 칸 */
  col: number;
  cols: number;
}

/** 하루 일정을 칸으로 — 서로 겹치는 묶음마다 빈 칸에 차례로, 묶음의 칸 수로 너비를 나눈다 */
export function layoutDay<T extends Pick<Schedule, "startTime" | "endTime" | "title">>(items: T[]): PlacedSlot<T>[] {
  const timed = items
    .map((item) => ({ item, slot: slotOf(item) }))
    .filter((x): x is { item: T; slot: { from: number; to: number } } => !!x.slot)
    .sort((a, b) => a.slot.from - b.slot.from || b.slot.to - a.slot.to || a.item.title.localeCompare(b.item.title, "ko"));
  const out: PlacedSlot<T>[] = [];
  let group: PlacedSlot<T>[] = [];
  let groupEnd = -1;
  let colEnds: number[] = [];
  const flush = () => {
    const cols = colEnds.length;
    for (const g of group) g.cols = cols;
    out.push(...group);
    group = [];
    colEnds = [];
  };
  for (const { item, slot } of timed) {
    if (slot.from >= groupEnd && group.length) flush();
    let col = colEnds.findIndex((end) => end <= slot.from);
    if (col < 0) col = colEnds.push(slot.to) - 1;
    else colEnds[col] = slot.to;
    group.push({ item, from: slot.from, to: slot.to, col, cols: 1 });
    groupEnd = Math.max(groupEnd, slot.to);
  }
  if (group.length) flush();
  return out;
}

/** 「이동주」 → 「동주」 — 세 글자 이름은 성을 뗀다. 그 밖엔 그대로 */
export const shortName = (name: string): string => {
  const n = name.trim();
  return /^[가-힣]{3}$/.test(n) ? n.slice(1) : n;
};

/** 「[PJ-2612-08 주거복지대전] 1차 설치 · 양재」 → { tag: "PJ-2612-08 주거복지대전", rest: "1차 설치 · 양재" } */
export function splitTitle(title: string): { tag?: string; rest: string } {
  const m = /^\s*\[([^\]]+)\]\s*(.*)$/.exec(title);
  return m ? { tag: m[1], rest: m[2] || m[1] } : { rest: title };
}

/** 칸 위아래 — 기본 08~22시, 이르거나 늦은 일정이 있으면 넓힌다 (시 단위) */
export function hourRange(items: Pick<Schedule, "startTime" | "endTime">[], base: [number, number] = [8, 22]): [number, number] {
  let [a, b] = base;
  for (const s of items) {
    const slot = slotOf(s);
    if (!slot) continue;
    a = Math.min(a, Math.floor(slot.from / 60));
    b = Math.max(b, Math.ceil(slot.to / 60));
  }
  return [a, Math.min(24, b)];
}

/** 프로젝트마다 다른 색 — 같은 계열 옅은 색끼리는 구분이 안 돼(사용자) 색상이 확실히 다른 것만 */
export const PROJECT_COLORS = [
  { bar: "#2563eb", bg: "#eff6ff", text: "#1e3a8a" }, // 파랑
  { bar: "#16a34a", bg: "#f0fdf4", text: "#14532d" }, // 초록
  { bar: "#ea580c", bg: "#fff7ed", text: "#7c2d12" }, // 주황
  { bar: "#9333ea", bg: "#faf5ff", text: "#581c87" }, // 보라
  { bar: "#db2777", bg: "#fdf2f8", text: "#831843" }, // 분홍
  { bar: "#0891b2", bg: "#ecfeff", text: "#164e63" }, // 청록
  { bar: "#ca8a04", bg: "#fefce8", text: "#713f12" }, // 노랑
  { bar: "#475569", bg: "#f1f5f9", text: "#0f172a" }, // 회색
] as const;
export const NO_PROJECT_COLOR = { bar: "#71717a", bg: "#fafafa", text: "#27272a" } as const;

/** 이번 주에 보이는 프로젝트에 차례로 색을 준다 — 한 주 안에서는 겹치지 않게 */
export function colorMap(projectIds: (string | undefined)[]): Map<string, (typeof PROJECT_COLORS)[number]> {
  const m = new Map<string, (typeof PROJECT_COLORS)[number]>();
  for (const id of projectIds) if (id && !m.has(id)) m.set(id, PROJECT_COLORS[m.size % PROJECT_COLORS.length]);
  return m;
}
