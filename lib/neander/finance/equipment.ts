// ============================================================
//  장비 배정 — 프로젝트마다 포토부스 · 사주 포토부스 · 키오스크 몇 대를 쓰는지, 날마다 겹치는지
// ------------------------------------------------------------
//  행사가 몰리는 달(2026-12 — 수원 · 교육AX · 농협 · 주거복지대전)에는 같은
//  날 장비가 보유 대수보다 많이 필요해진다. 프로젝트에 배정 대수를 적어 두면
//  달력(ProjectCalendar)과 상세 화면이 날마다 더해 보고, 넘치면 알린다.
//
//  · 쓰는 날 = 설치 첫날(납기)부터 행사 끝날(진행 종료일)까지. 2026-11-13 규칙으로 납기가
//    설치 첫날이라 전날 설치하는 행사도 그날부터 잡힌다. 진행 시작일은 문의 받은 날인 건이
//    있어(경남정보대 11/9 문의 · 12/1 행사) 납기가 종료일보다 늦지 않으면 시작일 대신 납기를 쓴다.
//    납기가 없으면 시작일부터. 납기가 종료일과 같은 옛 규칙(10-29 「마지막 날」) 건은 하루로
//    잡히니, 장비를 적을 때 납기를 설치 첫날로 고친다.
//  · 취소 · 보류(연락 두절, 2026-11-16 사용자) 프로젝트는 세지 않는다. 심사 중은 센다 — 수주 전에 겹침을 봐야 한다.
//  · 보유 대수는 여기 상수(2026-11-13 사용자: 포토부스 3 · 키오스크 3 → 2026-11-26 사용자:
//    12/1 증설을 미리 반영해 키오스크 4 → 2026-12-05 사용자: 키오스크 5대가 됨).
//    사주 포토부스는 그 3대와 따로 있는 전용 부스라 종류를 나눠 센다(2026-11-14 사용자 —
//    대수는 말하지 않아 1대로 둠). 장비를 사거나 팔면 EQUIPMENT_OWNED 를 고친다.
//    2026-12-02 화면 이름을 「로봇 부스」로 — 같은 로봇 기기에서 사주 말고 다른 프로그램(주거복지대전 HOME FIT!)도 돌린다. 키 sajuBooth 는 그대로.
//  · 2026-12-11 시간으로 센다 — 팀 일정(neander_schedules)에 프로젝트 · 시간 · 장비를 적으면 그 프로젝트는
//    일정 시각으로 센다(EquipmentBlock). 같은 날 오전 설치와 오후 다른 행사가 겹치지 않는다. 일정이 없는 프로젝트는 예전처럼 하루 단위.
//  · 종류를 더하면 DB 에 그 키로 저장된다. 이름(키)은 바꾸지 말 것 — 예전 배정이 사라진다.
// ============================================================

import { addDays } from "@/lib/neander/format";

export const EQUIPMENT_KINDS = ["photobooth", "sajuBooth", "kiosk"] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

export const EQUIPMENT_LABEL: Record<EquipmentKind, string> = { photobooth: "포토부스", sajuBooth: "로봇 부스", kiosk: "키오스크" };

/** 보유 대수 — 2026-11-13 사용자 「포토부스 3대, 키오스크 3대」 · 2026-11-14 「사주 포토부스는 별도(3대에 안 들어감)」 · 2026-11-26 키오스크 4대(12/1 증설 미리 반영) · 2026-12-05 키오스크 5대 · 2026-12-11 로봇 부스 2대(SBS 방송용 새 기기) */
export const EQUIPMENT_OWNED: Record<EquipmentKind, number> = { photobooth: 3, sajuBooth: 2, kiosk: 5 };

/** 한 프로젝트에 적을 수 있는 최대 — 오타(30 → 3)를 막는 정도 */
export const EQUIPMENT_MAX = 20;

/** 프로젝트에 배정한 대수. 0 인 종류는 두지 않는다 */
export type ProjectEquipment = Partial<Record<EquipmentKind, number>>;

export function sanitizeEquipment(raw: unknown): ProjectEquipment | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: ProjectEquipment = {};
  for (const k of EQUIPMENT_KINDS) {
    const n = Math.round(Number((raw as Record<string, unknown>)[k]));
    if (Number.isFinite(n) && n > 0) out[k] = Math.min(EQUIPMENT_MAX, n);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const hasEquipment = (e: ProjectEquipment | undefined): boolean => EQUIPMENT_KINDS.some((k) => (e?.[k] ?? 0) > 0);

/** 「포토부스 2 · 로봇 부스 1 · 키오스크 1」 */
export const equipmentText = (e: ProjectEquipment | undefined): string =>
  EQUIPMENT_KINDS.filter((k) => (e?.[k] ?? 0) > 0)
    .map((k) => `${EQUIPMENT_LABEL[k]} ${e![k]}`)
    .join(" · ");

export interface EquipmentProject {
  id: string;
  name: string;
  status: string;
  startDate?: string;
  endDate?: string;
  deliveryDate?: string;
  equipment?: ProjectEquipment;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 장비를 쓰는 날 — 납기(설치 첫날) ~ 진행 종료일. 납기가 없거나 종료일보다 늦으면 시작일부터.
 * 날짜가 하나도 없으면 null.
 */
export function equipmentRange(p: Pick<EquipmentProject, "startDate" | "endDate" | "deliveryDate">): { from: string; to: string } | null {
  const ok = (d: string | undefined) => (typeof d === "string" && YMD.test(d) ? d : undefined);
  const s = ok(p.startDate);
  const e = ok(p.endDate);
  const d = ok(p.deliveryDate);
  const from = d && (!e || d <= e) ? d : (s ?? d ?? e);
  if (!from) return null;
  const to = [e, d, s].filter((x): x is string => !!x && x >= from).sort().at(-1) ?? from;
  return { from, to: e && e >= from ? e : to };
}

export interface EquipmentUser {
  id: string;
  name: string;
  status: string;
  count: number;
}

/** 분 단위 구간 — 그날 0시부터 (0 ~ 1440) */
export interface MinuteSpan {
  from: number;
  to: number;
}

export interface EquipmentDay {
  /** 그날 가장 많이 겹친 순간의 대수 */
  used: Record<EquipmentKind, number>;
  /** 그 순간에 쓰는 프로젝트 */
  users: Record<EquipmentKind, EquipmentUser[]>;
  /** 보유를 넘는 시간대 (분) — 시간을 모르는 프로젝트만 걸리면 하루 전체(0 ~ 1440) */
  over: Record<EquipmentKind, MinuteSpan[]>;
  /** 그날 일정 시간으로 센 프로젝트가 있는가 */
  timed: boolean;
  /** 행사별로 — 그날 그 프로젝트가 가장 많이 쓴 대수 (종류마다). 많이 쓰는 행사 먼저 */
  byProject: EquipmentShare[];
}

/** 하루 안에서 한 프로젝트가 쓰는 장비 */
export interface EquipmentShare {
  id: string;
  name: string;
  status: string;
  equipment: ProjectEquipment;
  /** 시간으로 센 「09:00~24:00」 — 하루 전체면 없음 */
  time?: string;
}

/**
 * 장비를 시간으로 잡는 일정 (팀 일정 neander_schedules 의 한 줄 — lib/neander/types.ts Schedule).
 * 장비를 적은 일정은 그 일정이 시작할 때부터 같은 프로젝트의 마지막 일정이 끝날 때까지 장비를 잡는다
 * (설치 일정에 적으면 철수 일정이 끝날 때까지). 시간이 없는 일정은 그날 하루 전체.
 * 프로젝트에 장비를 적은 일정이 하나라도 있으면 그 프로젝트는 일정으로 세고, 프로젝트의 장비 대수 · 기간은 쓰지 않는다.
 */
export interface EquipmentBlock {
  id: string;
  projectId?: string;
  date: string;
  startTime?: string;
  endTime?: string;
  equipment?: ProjectEquipment;
}

/** 쓰는 날이 이보다 길면 잘못 적은 날짜로 보고 세지 않는다(월 대행 1년치 같은 것) */
const MAX_RANGE_DAYS = 120;
const DAY_MIN = 1440;
const HM = /^([01]\d|2[0-4]):([0-5]\d)$/;

const dayNum = (ymd: string) => Math.round(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000);
const ymdOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
/** "09:30" → 570 · 잘못된 값은 null */
export function hmToMin(hm: string | undefined): number | null {
  const m = typeof hm === "string" ? HM.exec(hm) : null;
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v > DAY_MIN ? null : v;
}
export const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** 일정 한 줄이 차지하는 절대 분 [시작, 끝). 시간이 없거나 끝이 시작보다 이르면 그날 하루 전체 */
export function blockSpan(b: Pick<EquipmentBlock, "date" | "startTime" | "endTime">): { s: number; e: number } | null {
  if (typeof b.date !== "string" || !YMD.test(b.date)) return null;
  const d0 = dayNum(b.date) * DAY_MIN;
  const s = hmToMin(b.startTime);
  const e = hmToMin(b.endTime);
  if (s === null) return { s: d0, e: d0 + DAY_MIN };
  return { s: d0 + s, e: d0 + (e !== null && e > s ? e : Math.min(DAY_MIN, s + 60)) };
}

interface Interval {
  user: Omit<EquipmentUser, "count">;
  kind: EquipmentKind;
  count: number;
  s: number;
  e: number;
  timed: boolean;
}

/** 프로젝트마다 장비를 잡는 구간 — 일정에 장비를 적었으면 일정으로, 아니면 기간(납기 ~ 종료일) 하루 단위로 */
export function equipmentIntervals(projects: EquipmentProject[], blocks: EquipmentBlock[] = []): Interval[] {
  const byProject = new Map<string, EquipmentBlock[]>();
  for (const b of blocks) {
    if (!b.projectId) continue;
    const list = byProject.get(b.projectId) ?? [];
    list.push(b);
    byProject.set(b.projectId, list);
  }
  const out: Interval[] = [];
  for (const p of projects) {
    if (p.status === "cancelled" || p.status === "hold") continue;
    const user = { id: p.id, name: p.name, status: p.status };
    const mine = (byProject.get(p.id) ?? []).map((b) => ({ b, span: blockSpan(b) })).filter((x): x is { b: EquipmentBlock; span: { s: number; e: number } } => !!x.span);
    const withEq = mine.filter((x) => hasEquipment(x.b.equipment));
    if (withEq.length > 0) {
      const end = Math.max(...mine.map((x) => x.span.e));
      for (const { b, span } of withEq) {
        const e = Math.max(end, span.e);
        if (e - span.s > MAX_RANGE_DAYS * DAY_MIN) continue;
        for (const k of EQUIPMENT_KINDS) {
          const n = b.equipment?.[k] ?? 0;
          if (n > 0) out.push({ user, kind: k, count: n, s: span.s, e, timed: !!b.startTime });
        }
      }
      continue;
    }
    if (!hasEquipment(p.equipment)) continue;
    const range = equipmentRange(p);
    if (!range) continue;
    const s = dayNum(range.from) * DAY_MIN;
    const e = Math.min(dayNum(range.to) + 1, dayNum(range.from) + MAX_RANGE_DAYS) * DAY_MIN;
    for (const k of EQUIPMENT_KINDS) {
      const n = p.equipment?.[k] ?? 0;
      if (n > 0) out.push({ user, kind: k, count: n, s, e, timed: false });
    }
  }
  return out;
}

const emptyDay = (): EquipmentDay => ({
  used: Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k, 0])) as Record<EquipmentKind, number>,
  users: Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k, []])) as unknown as Record<EquipmentKind, EquipmentUser[]>,
  over: Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k, []])) as unknown as Record<EquipmentKind, MinuteSpan[]>,
  timed: false,
  byProject: [],
});

/** 구간들이 가장 많이 겹친 순간의 합 */
function peakSum(spans: { s: number; e: number; count: number }[]): number {
  let peak = 0;
  for (const a of spans) {
    const sum = spans.filter((b) => b.s <= a.s && b.e > a.s).reduce((n, b) => n + b.count, 0);
    if (sum > peak) peak = sum;
  }
  return peak;
}

/**
 * 날짜 → 그날 가장 많이 겹친 순간의 대수 · 그때 쓰는 프로젝트 · 모자라는 시간대.
 * 장비를 적은 프로젝트만, 취소 · 보류 빼고. blocks(팀 일정)를 주면 그 프로젝트는 시간으로 센다 — 같은 날이라도
 * 오전에 끝나는 설치와 오후 행사는 겹치지 않는다.
 */
export function equipmentByDay(projects: EquipmentProject[], blocks: EquipmentBlock[] = [], owned: Record<EquipmentKind, number> = EQUIPMENT_OWNED): Map<string, EquipmentDay> {
  const intervals = equipmentIntervals(projects, blocks);
  // 날마다 걸치는 구간을 모은다
  const perDay = new Map<number, Interval[]>();
  for (const iv of intervals) {
    for (let d = Math.floor(iv.s / DAY_MIN); d * DAY_MIN < iv.e; d++) {
      const list = perDay.get(d) ?? [];
      list.push(iv);
      perDay.set(d, list);
    }
  }
  const days = new Map<string, EquipmentDay>();
  for (const [d, list] of [...perDay.entries()].sort((a, b) => a[0] - b[0])) {
    const day = emptyDay();
    const d0 = d * DAY_MIN;
    day.timed = list.some((iv) => iv.timed);
    for (const k of EQUIPMENT_KINDS) {
      const mine = list.filter((iv) => iv.kind === k).map((iv) => ({ iv, s: Math.max(iv.s, d0) - d0, e: Math.min(iv.e, d0 + DAY_MIN) - d0 }));
      if (mine.length === 0) continue;
      // 바뀌는 순간마다 합을 본다
      const cuts = [...new Set(mine.flatMap((x) => [x.s, x.e]))].sort((a, b) => a - b);
      let peak = 0;
      let peakAt = 0;
      let open: MinuteSpan | null = null;
      for (let i = 0; i < cuts.length - 1; i++) {
        const t = cuts[i];
        const sum = mine.filter((x) => x.s <= t && x.e > t).reduce((n, x) => n + x.iv.count, 0);
        if (sum > peak) {
          peak = sum;
          peakAt = t;
        }
        if (sum > owned[k]) {
          if (open && open.to === t) open.to = cuts[i + 1];
          else day.over[k].push((open = { from: t, to: cuts[i + 1] }));
        } else open = null;
      }
      day.used[k] = peak;
      const at = new Map<string, EquipmentUser>();
      for (const x of mine) {
        if (!(x.s <= peakAt && x.e > peakAt)) continue;
        const u = at.get(x.iv.user.id);
        if (u) u.count += x.iv.count;
        else at.set(x.iv.user.id, { ...x.iv.user, count: x.iv.count });
      }
      day.users[k] = [...at.values()];
    }
    // 행사별 — 그 프로젝트가 그날 가장 많이 쓴 대수
    const ids = [...new Set(list.map((iv) => iv.user.id))];
    day.byProject = ids
      .map((id) => {
        const mine = list.filter((iv) => iv.user.id === id).map((iv) => ({ iv, s: Math.max(iv.s, d0) - d0, e: Math.min(iv.e, d0 + DAY_MIN) - d0, count: iv.count }));
        const equipment: ProjectEquipment = {};
        for (const k of EQUIPMENT_KINDS) {
          const n = peakSum(mine.filter((x) => x.iv.kind === k));
          if (n > 0) equipment[k] = n;
        }
        const from = Math.min(...mine.map((x) => x.s));
        const to = Math.max(...mine.map((x) => x.e));
        const time = from === 0 && to === DAY_MIN ? undefined : `${minToHm(from)}~${minToHm(to)}`;
        return { ...mine[0].iv.user, equipment, time };
      })
      .sort((a, b) => EQUIPMENT_KINDS.reduce((n, k) => n + (b.equipment[k] ?? 0), 0) - EQUIPMENT_KINDS.reduce((n, k) => n + (a.equipment[k] ?? 0), 0) || a.name.localeCompare(b.name, "ko"));
    days.set(ymdOf(d), day);
  }
  return days;
}

export interface EquipmentConflict {
  kind: EquipmentKind;
  from: string;
  to: string;
  need: number;
  owned: number;
  users: EquipmentUser[];
  /** 하루짜리 겹침의 모자라는 시간대 「12:00~21:00」 — 하루 전체면 없음 */
  time?: string;
}

/**
 * 보유 대수를 넘는 날들. 이어진 날 중 같은 프로젝트 · 같은 대수면 한 묶음으로
 * (「12/11~12/12 포토부스 4대 — 보유 3」).
 */
export function equipmentConflicts(byDay: Map<string, EquipmentDay>, owned: Record<EquipmentKind, number> = EQUIPMENT_OWNED): EquipmentConflict[] {
  const out: (EquipmentConflict & { sig: string })[] = [];
  const dates = [...byDay.keys()].sort();
  for (const kind of EQUIPMENT_KINDS) {
    let open: (EquipmentConflict & { sig: string }) | null = null;
    for (const d of dates) {
      const day = byDay.get(d)!;
      const need = day.used[kind];
      if (need <= owned[kind]) {
        open = null;
        continue;
      }
      const sig = `${need}|${day.users[kind].map((u) => `${u.id}:${u.count}`).join(",")}`;
      if (open && open.sig === sig && addDays(open.to, 1) === d) {
        open.to = d;
        open.time = undefined;
        continue;
      }
      const spans = day.over[kind];
      const time = spans.length > 0 && !(spans.length === 1 && spans[0].from === 0 && spans[0].to === DAY_MIN) ? spans.map((x) => `${minToHm(x.from)}~${minToHm(x.to)}`).join(", ") : undefined;
      open = { kind, from: d, to: d, need, owned: owned[kind], users: day.users[kind], sig, time };
      out.push(open);
    }
  }
  return out
    .map(({ sig: _sig, ...c }): EquipmentConflict => c)
    .sort((a, b) => a.from.localeCompare(b.from) || a.kind.localeCompare(b.kind));
}

/** 이 기간과 겹치는 겹침만 */
export const conflictsBetween = (list: EquipmentConflict[], from: string, to: string): EquipmentConflict[] =>
  list.filter((c) => c.from <= to && c.to >= from);
