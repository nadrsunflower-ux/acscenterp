// GL AI STUDIO 업체 관리 사이트(gl-studio-admin · 원본 alstudio/gl-studio-web/src/lib/dates.ts)의 사본 — AI STUDIO 홈이
// 그쪽 /api/state 를 같은 규칙으로 읽으려고 그대로 가져왔다. 그쪽 계산 · 자료 모양이 바뀌면 여기도 같이 맞춘다.

import type { ISODate, Month } from "./types";

/** 모든 날짜는 한국 시간 기준의 "YYYY-MM-DD" 문자열로 다룹니다. */
const TZ = "Asia/Seoul";
const DAY = 86_400_000;

export const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;

export function dateKST(at: Date | string | number = new Date()): ISODate {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date(at));
}

export function timeKST(at: Date | string | number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

const utc = (d: ISODate) => Date.parse(d + "T00:00:00Z");
const iso = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);

export function isDate(v: unknown): v is ISODate {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v)) && iso(utc(v)) === v;
}

export function isMonth(v: unknown): v is Month {
  return typeof v === "string" && isDate(v + "-01");
}

export const addDays = (d: ISODate, n: number): ISODate => iso(utc(d) + n * DAY);
export const diffDays = (from: ISODate, to: ISODate): number => Math.round((utc(to) - utc(from)) / DAY);
/** 0 = 월요일 … 6 = 일요일 */
export const weekday = (d: ISODate): number => (new Date(utc(d)).getUTCDay() + 6) % 7;

export const monthOf = (d: ISODate): Month => d.slice(0, 7);
export const firstDay = (m: Month): ISODate => m + "-01";
export const lastDay = (m: Month): ISODate => addDays(firstDay(addMonths(m, 1)), -1);

export function addMonths(m: Month, n: number): Month {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
}

/** 그 달의 n일. 짧은 달이면 말일로 맞춥니다(31일 → 30일). */
export function dayInMonth(m: Month, day: number): ISODate {
  const last = lastDay(m);
  return Number(last.slice(8)) < day ? last : `${m}-${String(day).padStart(2, "0")}`;
}

export interface Day {
  date: ISODate;
  inRange: boolean;
}

/** from~to 를 덮는 월요일 시작 주들 */
export function weeksOf(from: ISODate, to: ISODate): Day[][] {
  const weeks: Day[][] = [];
  let cursor = addDays(from, -weekday(from));
  while (cursor <= to) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(cursor, i);
        return { date, inRange: date >= from && date <= to };
      }),
    );
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

export const inRange = (d: ISODate, from: ISODate, to: ISODate) => d >= from && d <= to;

/* ── 표기 ── */
export const dayNum = (d: ISODate) => Number(d.slice(8));
export const monthNum = (d: ISODate | Month) => Number(d.slice(5, 7));
export const fmtMonth = (m: Month) => `${m.slice(0, 4)}년 ${monthNum(m)}월`;
export const fmtMD = (d: ISODate) => `${monthNum(d)}월 ${dayNum(d)}일`;
export const fmtMDW = (d: ISODate) => `${fmtMD(d)} (${WEEKDAYS[weekday(d)]})`;
export const fmtDot = (d: ISODate) => `${monthNum(d)}.${dayNum(d)}`;
export const fmtSlash = (d: ISODate) => `${monthNum(d)}/${dayNum(d)}`;
export const fmtRange = (from: ISODate, to: ISODate) => `${fmtDot(from)} – ${fmtDot(to)}`;

/** 0 → 오늘, 양수 → D-n, 음수 → n일 지남 */
export function fmtDday(today: ISODate, d: ISODate): string {
  const n = diffDays(today, d);
  return n === 0 ? "오늘" : n > 0 ? `D-${n}` : `${-n}일 지남`;
}

export function fmtStamp(at: string): string {
  return `${fmtMD(dateKST(at))} ${timeKST(at)}`;
}
