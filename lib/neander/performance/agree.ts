// ============================================================
//  심사 셋이 얼마나 비슷하게 보았나 — 심사 기록 화면의 표 (순수 함수)
// ------------------------------------------------------------
//  심사마다 혼자 매긴 판단으로 낸 점수(solo)를 견준다. 점수는 셋의 가운데 값으로 정하므로, 가운데보다 낮으면
//  더 짜게, 높으면 더 후하게 본 것이다.
// ============================================================
import type { Settlement } from "./engine";
import type { PerfItem } from "./model";

/** 이보다 덜 다르면 같게 본 것이다 */
const SAME = 0.005;

export interface Apart {
  id: string;
  /** 심사 → 혼자 낸 점수 */
  solo: Record<string, number>;
  /** 가장 후한 점수에서 가장 짠 점수를 뺀 것 */
  gap: number;
  /** 가장 후한 점수가 가장 짠 점수의 몇 배인가 */
  ratio: number;
}
export interface Agree {
  /** 둘 이상이 답한 성과 수 */
  count: number;
  /** 가장 짠 심사와 가장 후한 심사가 두 배 안에 있는 것 */
  close: number;
  /** 크게 갈려 서로의 이유를 읽고 다시 매긴 것 */
  again: number;
  judges: { key: string; hard: number; same: number; kind: number }[];
  /** 점수 차이가 큰 것부터 */
  apart: Apart[];
}

export function agreement(items: PerfItem[], s: Settlement, keys: string[]): Agree {
  const rows = items.flatMap((i) => {
    const solo = !i.void && s.items[i.id] ? i.months[s.month]?.verdict.solo : undefined;
    const values = solo ? Object.values(solo).sort((a, b) => a - b) : [];
    if (!solo || values.length < 2) return [];
    const [low, high] = [values[0], values[values.length - 1]];
    return [{ id: i.id, solo, mid: values[(values.length - 1) >> 1], gap: high - low, ratio: low > 0 ? high / low : high > 0 ? Infinity : 1 }];
  });
  return {
    count: rows.length,
    close: rows.filter((r) => r.ratio <= 2).length,
    again: items.filter((i) => !i.void && (i.months[s.month]?.rounds ?? 1) > 1).length,
    judges: keys.map((key) => {
      const at = { key, hard: 0, same: 0, kind: 0 };
      rows.forEach(({ solo, mid }) => {
        if (solo[key] === undefined) return;
        const off = mid > 0 && solo[key] > 0 ? Math.log2(solo[key] / mid) : solo[key] - mid;
        at[Math.abs(off) < SAME ? "same" : off < 0 ? "hard" : "kind"] += 1;
      });
      return at;
    }),
    apart: rows.map(({ id, solo, gap, ratio }) => ({ id, solo, gap, ratio })).sort((a, b) => b.gap - a.gap || a.id.localeCompare(b.id)),
  };
}
