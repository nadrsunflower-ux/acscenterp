// ============================================================
//  사업 하나의 돈이 어느 성과에서 누구에게 갔나 (순수 함수)
// ------------------------------------------------------------
//  정산표에서 사업을 펼치면 이 줄들이 나온다. 사람이 받은 돈을 그 사람의 성과에 100원 단위로 나눠 적으므로,
//  한 사람의 칸을 아래로 더하면 그 사업에서 받은 금액과 1원도 다르지 않다.
// ============================================================
import type { Settlement } from "./engine";
import { PAY_UNIT, type Biz } from "./rules";

export interface MoneyRow {
  /** 성과 */
  id: string;
  /** 사람 → 원. 몫은 있는데 100원이 안 되면 0 */
  won: Record<string, number>;
  total: number;
  /** 다른 사업에 올린 성과가 이 사업의 일을 도와서 받은 돈 */
  helped: boolean;
}

/** 같은 정산은 한 번만 센다 — 목록 · 상세 · 정산표가 같은 줄을 나눠 쓴다 */
const kept = new WeakMap<Settlement, Partial<Record<Biz, MoneyRow[]>>>();
/** 큰 금액부터. 한 성과에서 직접 받은 몫과 도와서 받은 몫은 한 줄로 더한다 */
export function moneyRows(s: Settlement, biz: Biz): MoneyRow[] {
  if (!kept.has(s)) kept.set(s, {});
  return (kept.get(s)![biz] ??= rowsOf(s, biz));
}
function rowsOf(s: Settlement, biz: Biz): MoneyRow[] {
  const r = s.biz[biz];
  const points = new Map<string, Record<string, number>>();
  for (const l of s.lines) {
    if (l.biz !== biz || l.points <= 0 || !(l.who in r.points)) continue;
    const of = points.get(l.item) ?? {};
    of[l.who] = (of[l.who] ?? 0) + l.points;
    points.set(l.item, of);
  }
  const rows: MoneyRow[] = [...points.keys()].map((id) => ({ id, won: {}, total: 0, helped: s.items[id]?.biz !== biz }));
  for (const who of Object.keys(r.won)) {
    const mine = rows.flatMap((row) => {
      const p = points.get(row.id)![who] ?? 0;
      const exact = p > 0 ? ((p / r.points[who]) * r.won[who]) / PAY_UNIT : 0;
      return p > 0 ? [{ row, exact, base: Math.floor(exact + 1e-9) }] : [];
    });
    let left = Math.round(r.won[who] / PAY_UNIT) - mine.reduce((n, m) => n + m.base, 0);
    mine.sort((a, b) => b.exact - b.base - (a.exact - a.base) || b.exact - a.exact || a.row.id.localeCompare(b.row.id));
    for (const m of mine) {
      const won = (m.base + (left-- > 0 ? 1 : 0)) * PAY_UNIT;
      m.row.won[who] = won;
      m.row.total += won;
    }
  }
  const all = (row: MoneyRow) => Object.values(points.get(row.id)!).reduce((a, b) => a + b, 0);
  return rows.sort((a, b) => b.total - a.total || all(b) - all(a) || a.id.localeCompare(b.id));
}

/** 여러 줄을 사람마다 더한 것 — 접어 둔 나머지를 한 줄로 적을 때 */
export function sumRows(rows: MoneyRow[]): Pick<MoneyRow, "won" | "total"> {
  const won: Record<string, number> = {};
  rows.forEach((r) => Object.entries(r.won).forEach(([who, n]) => (won[who] = (won[who] ?? 0) + n)));
  return { won, total: rows.reduce((n, r) => n + r.total, 0) };
}
