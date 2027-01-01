import "server-only";

// ============================================================
//  받은 값 다듬기 — 라우트와 동작들이 같이 쓴다
// ============================================================
import { fitJosa } from "../blind";
import { isMonth } from "../model";
import { tooLong } from "../tidy";

export type Body = Record<string, unknown>;

export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 받은 글 — 너무 길면 말없이 자르지 않고 까닭을 던진다. 저장했다고 뜨는데 뒷부분이 사라지지 않게 */
export const text = (v: unknown, max: number, what: string): string => {
  const over = tooLong(what, v, max);
  if (over) throw new Error(over);
  return typeof v === "string" ? v.replace(/\u0000/g, "").trim() : "";
};
export const idOf = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !/^[\w-]{1,80}$/.test(v)) throw new Error(`${what}${fitJosa(what, "을")} 지정해 주세요.`);
  return v;
};
export const monthOf = (v: unknown, start: string): string => {
  const m = isMonth(v) ? v : kstToday().slice(0, 7);
  if (m < start) throw new Error("시작한 달보다 앞은 볼 수 없습니다.");
  if (m > kstToday().slice(0, 7)) throw new Error("아직 오지 않은 달입니다.");
  return m;
};
export const monthOnly = (m: string) => `${Number(m.slice(5))}월`;
/** 「1월 3일 14시」 */
export const hourOf = (ms: number) => {
  const d = new Date(ms + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${d.getUTCHours()}시`;
};
