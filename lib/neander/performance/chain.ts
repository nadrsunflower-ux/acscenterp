// ============================================================
//  공개 기록의 사슬 — 한 줄이 앞줄의 지문을 품는다
// ------------------------------------------------------------
//  나중에 한 줄이라도 고치거나 지우면 그 뒤 지문이 모두 어긋난다. 서버가 쓰고(node crypto),
//  화면은 브라우저의 WebCrypto 로 처음부터 다시 계산해 본다 — 서버를 믿지 않아도 확인된다.
// ============================================================
import type { LogRow } from "./model";

/** 열쇠 순서가 달라도 같은 글이 되는 JSON (undefined 는 뺀다) */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}
export const GENESIS = "0".repeat(64);
/** 지문을 뜨는 글 — hash 칸만 뺀 한 줄 전체 */
export const chainInput = (row: Omit<LogRow, "hash">) => {
  const { seq, at, actor, by, kind, month, itemId, text, data, prev } = row;
  return canonical({ seq, at, actor, by, kind, month, itemId, text, data, prev });
};
export type ChainCheck = { ok: true; count: number } | { ok: false; count: number; brokenAt: number; why: string };

/** 처음부터 끝까지 다시 계산 */
export async function verifyChain(rows: LogRow[], sha256: (s: string) => Promise<string>, head?: { seq: number; hash: string }): Promise<ChainCheck> {
  let prev = GENESIS;
  const sorted = [...rows].sort((a, b) => a.seq - b.seq);
  for (const [i, r] of sorted.entries()) {
    if (r.seq !== i + 1) return { ok: false, count: i, brokenAt: i + 1, why: "빠진 줄이 있습니다" };
    if (r.prev !== prev) return { ok: false, count: i, brokenAt: r.seq, why: "앞줄과 이어지지 않습니다" };
    if ((await sha256(chainInput(r))) !== r.hash) return { ok: false, count: i, brokenAt: r.seq, why: "내용이 적힌 뒤 바뀌었습니다" };
    prev = r.hash;
  }
  if (head && (head.seq !== sorted.length || head.hash !== prev)) return { ok: false, count: sorted.length, brokenAt: sorted.length + 1, why: "마지막 줄이 지워졌습니다" };
  return { ok: true, count: sorted.length };
}
