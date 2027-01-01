// ============================================================
//  성과 관리 — 받은 값 다듬기 (서버 · 화면이 같이 쓴다 · 순수 함수)
// ------------------------------------------------------------
//  너무 길거나 많으면 말없이 자르지 않고 까닭을 돌려준다. 저장했다고 뜨는데 뒷부분이 사라지지 않게.
//  한 줄로 적는 칸에 든 줄바꿈은 빈칸으로 바꾼다. 심사가 읽는 글에 없는 칸을 지어내지 못하게.
// ============================================================
import { isYmd, rootKey, shortId, type ItemInput } from "./model";
import { BIZ, TYPES, isBiz, isType } from "./rules";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");
const num = (v: unknown, min: number, max: number, or = min) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : or;
};
/** 한 줄로 적는 칸 — 줄을 바꿔 심사가 읽는 글에 없는 칸을 지어내지 못하게 */
const line = (v: unknown, max: number) => text(v, 1e6).replace(/\s*[\r\n\u0085\u2028\u2029]+\s*/g, " ").slice(0, max);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
/** 칸마다 적을 수 있는 길이와 개수 — 넘으면 말없이 자르지 않고 까닭을 말한다. draft 는 한 번에 정리하는 글 */
export const LONGEST = { title: 80, summary: 4000, root: 40, did: 600, otherWho: 500, baseline: 1000, memo: 300, entry: 2000, objection: 1000, reason: 500, how: 300, proof: 160, draft: 20_000 } as const;
export const EVIDENCE_MAX = 20;
export const QTY_MAX = 6;
/** 너무 길면 그 까닭 — what 은 칸의 이름 */
export const tooLong = (what: string, v: unknown, max: number): string | undefined => {
  const n = typeof v === "string" ? v.trim().length : 0;
  return n > max ? `「${what}」에는 ${max.toLocaleString("ko-KR")}자까지 적을 수 있습니다. 지금 ${n.toLocaleString("ko-KR")}자입니다.` : undefined;
};
const longest = (rows: [string, unknown, number][]) => rows.map(([what, v, max]) => tooLong(what, v, max)).find(Boolean);
/** 칸이 너무 길거나 줄이 너무 많으면 그 까닭 — 화면은 저장하기 전에, 서버는 받은 뒤에 같은 것을 본다 */
export function overLong(raw: object): string | undefined {
  const r = raw as Record<string, unknown>;
  const [team, counted, proved] = [list(r.people), list(r.qty), list(r.evidence)];
  const memo = r.money && typeof r.money === "object" ? (r.money as Record<string, unknown>).note : undefined;
  return longest([
    ["제목", r.title, LONGEST.title], ["내용", r.summary, LONGEST.summary], ["묶음 이름", r.rootLabel, LONGEST.root], ...team.map((p): [string, unknown, number] => ["한 일", p.did, LONGEST.did]),
    ["네 사람 밖에서 한 일", r.otherWho, LONGEST.otherWho], ["전부터 있던 것", r.baseline, LONGEST.baseline], ["금액 메모", memo, LONGEST.memo],
    ...counted.flatMap((q): [string, unknown, number][] => [["무엇을 셌나", q.label, 40], ["단위", q.unit, 12], ["어디서 센 수인가", q.source, 200]]),
    ...proved.flatMap((e): [string, unknown, number][] => [["근거 이름", e.label, LONGEST.proof], ["근거 주소", e.url, 600], ["근거 메모", e.note, 400]]),
  ]) ?? (proved.length > EVIDENCE_MAX ? `근거는 ${EVIDENCE_MAX}개까지 적을 수 있습니다. 지금 ${proved.length}개입니다. 비슷한 것은 하나로 묶어 주세요.`
    : counted.length > QTY_MAX ? `수량은 ${QTY_MAX}줄까지 적을 수 있습니다. 지금 ${counted.length}줄입니다.` : undefined);
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };
/** Firestore 문서 이름으로 쓸 수 있는 글자만 — 「/」 가 든 값 하나로 화면 전체가 멈추지 않게 */
export const isDocId = (v: string) => /^[\w-]{1,60}$/.test(v);

/** 주소는 http(s) 만 — javascript: 같은 것이 화면의 링크가 되지 않게. 앞을 빼고 적은 주소는 https 로 본다. 읽을 수 없으면 null */
export const urlOf = (v: unknown): string | undefined | null => {
  const s = text(v, 600);
  if (!s) return undefined;
  const full = /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(s) ? `https://${s}` : s;
  return /^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(full) ? full : null;
};

export function sanitizeItem(raw: unknown, execIds: string[]): Checked<ItemInput> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const [team, counted, proved] = [list(r.people), list(r.qty), list(r.evidence)];
  const m = (r.money && typeof r.money === "object" ? r.money : null) as Record<string, unknown> | null;
  const over = overLong(r);
  if (over) return { ok: false, error: over };
  const title = line(r.title, LONGEST.title);
  if (title.length < 2) return { ok: false, error: "무엇을 해냈는지 제목을 적어 주세요." };
  const summary = text(r.summary, LONGEST.summary);
  if (summary.length < 5) return { ok: false, error: "무엇을 했는지 한두 문장으로 적어 주세요." };
  if (!isBiz(r.biz)) return { ok: false, error: `사업을 골라 주세요 (${BIZ.length}개 중 하나).` };
  if (!isType(r.type)) return { ok: false, error: `유형을 골라 주세요 (${TYPES.length}개 중 하나).` };
  const seen = new Set<string>();
  const people = team
    .map((p) => ({ id: text(p.id, 60), did: text(p.did, LONGEST.did), claim: Math.round(num(p.claim, 0, 100)) }))
    .filter((p) => execIds.includes(p.id) && !seen.has(p.id) && !!seen.add(p.id))
    .sort((a, b) => execIds.indexOf(a.id) - execIds.indexOf(b.id));
  if (!people.length) return { ok: false, error: "함께 한 사람을 한 명 이상 골라 주세요." };
  const other = Math.round(num(r.other, 0, 100));
  const sum = people.reduce((n, p) => n + p.claim, 0) + other;
  if (Math.abs(sum - 100) > 1) return { ok: false, error: `몫을 모두 더하면 100%여야 합니다 (지금 ${sum}%).` };
  const start = isYmd(r.start) ? r.start : undefined;
  const end = isYmd(r.end) ? r.end : undefined;
  if (start && end && start > end) return { ok: false, error: "시작한 날이 끝난 날보다 늦습니다." };
  const counts = counted.map((q) => ({ label: line(q.label, 40), before: num(q.before, 0, 1e12), after: num(q.after, 0, 1e12), unit: line(q.unit, 12), source: line(q.source, 200) || undefined }));
  if (counts.some((q) => !q.label && q.after > 0)) return { ok: false, error: "무엇을 센 수량인지 이름을 적어 주세요." };
  const qty = counts.filter((q) => q.label && q.after > 0);
  const proofs = proved.map((e) => ({ id: text(e.id, 20) || shortId(), label: line(e.label, LONGEST.proof), url: urlOf(e.url), note: text(e.note, 400) || undefined, told: text(e.url, 80) }));
  const bad = proofs.find((e) => e.url === null);
  if (bad) return { ok: false, error: `근거 주소 「${bad.told}」를 읽을 수 없습니다. https:// 로 시작하는 주소를 적거나, 주소는 비우고 이름만 적어 주세요.` };
  const amount = m ? Math.round(num(m.amount, 0, 1e11)) : 0;
  const projectId = (m && text(m.projectId, 80)) || undefined;
  if (projectId && !isDocId(projectId)) return { ok: false, error: "장부의 계약을 읽을 수 없습니다. 계약을 다시 골라 주세요." };
  const note = m ? text(m.note, LONGEST.memo) || undefined : undefined;
  const rootLabel = line(r.rootLabel, LONGEST.root) || title;
  return {
    ok: true,
    value: {
      title, summary, biz: r.biz, type: r.type,
      root: rootKey(text(r.root, 60) || rootLabel) || rootKey(title) || "root", rootLabel,
      start, end, people, other, otherWho: (other > 0 && text(r.otherWho, LONGEST.otherWho)) || undefined, qty,
      money: amount > 0 || projectId || note ? { amount, note, projectId } : undefined,
      baseline: text(r.baseline, LONGEST.baseline) || undefined,
      evidence: proofs.filter((e) => e.label || e.url).map(({ id, label, url, note: memo }) => ({ id, label: label || url!, url: url ?? undefined, note: memo })),
    },
  };
}
