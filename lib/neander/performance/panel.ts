// ============================================================
//  심사단 — 어느 AI 가 무엇을 하는지 · 답을 판단(Opinion)으로 다듬기
// ------------------------------------------------------------
//  심사 셋은 모두 다른 회사의 모델이다. 한 회사 모델의 버릇이 점수가 되지 않게.
//  감사 셋은 심사에 쓰지 않은 모델이 한다. 회사는 심사와 겹치지만, 점수를 올릴 수 없고 심사가 쓴 이유도 받지 않는다.
//  감사도 셋이 저마다 보고 둘 이상이 함께 짚은 것만 점수에 넣는다(server/ballot.ts). 하나는 답하지 못해도 이어진다.
//  기록 AI 는 이름을 가린 글을 칸에 맞춰 옮기기만 하고 점수는 보지도 매기지도 않는다.
//  부르는 데 돈이 들지 않게, 임원이 이미 내고 있는 구독으로 그 사람의 PC 에서 부른다 (pcs.ts · scripts/neander/performance-judge).
//  「누구의 AI 냐」 로 다투지 않게 어느 PC 가 답했는지 심사마다 남기고, 세 사람의 PC 가 켜져 있으면 셋을 하나씩 나눠 맡긴다.
// ============================================================
import { makeMask, type Mask } from "./blind";
import type { Opinion } from "./model";
import type { Effort, Tool } from "./pcs";
import { CRITERIA, isBiz, isType, type Criterion } from "./rules";
import { isGrade } from "./model";

export interface PanelMember {
  key: string;
  label: string;
  maker: string;
  /** 부르는 프로그램 */
  tool: Tool;
  model: string;
  effort: Effort;
}
export const JUDGES: PanelMember[] = [
  { key: "claude", label: "심사 1", maker: "Anthropic", tool: "claude", model: "claude-sonnet-5-6", effort: "medium" },
  { key: "gpt", label: "심사 2", maker: "OpenAI", tool: "codex", model: "gpt-6.2-sol", effort: "medium" },
  { key: "gemini", label: "심사 3", maker: "Google", tool: "agy", model: "gemini-4-hydrogen", effort: "medium" },
];
/** 셋 모두 심어 둔 부풀리기를 빠짐없이 찾고 멀쩡한 성과는 깎지 않았다 (docs/performance.md) */
export const AUDITORS: PanelMember[] = [
  { key: "gpt", label: "감사 1", maker: "OpenAI", tool: "codex", model: "gpt-6.3-astra", effort: "low" },
  { key: "claude", label: "감사 2", maker: "Anthropic", tool: "claude", model: "claude-opus-5-6", effort: "low" },
  { key: "gemini", label: "감사 3", maker: "Google", tool: "agy", model: "gemini-4-neon", effort: "low" },
];
export const RECORDER: PanelMember = { key: "record", label: "기록", maker: "Anthropic", tool: "claude", model: "claude-sonnet-5-6", effort: "low" };
export const judgeOf = (key: string) => JUDGES.find((j) => j.key === key);

/** 이유를 적는 칸 — 답에 다른 칸이 섞여 와도 옮기지 않는다 */
export const WHY_KEYS = ["stage", "already", "size", ...CRITERIA, "keep", "grade", "shares", "biz"];
/** 심사 한 곳이 적은 이유 — 이름을 되돌린 글 */
export interface Reasons {
  why: Record<string, string>;
  verdict: string;
  need: string;
  note: string;
  links: Record<string, string>;
}

const num = (v: unknown, a: number, b: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : or);
const txt = (v: unknown, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 심사 AI 의 답 → 판단. 모양이 어긋나면 null (그 심사는 없던 것으로) */
export function toOpinion(raw: unknown, judge: string, mask: Mask, peopleIds: string[], linkCode: Map<string, string>): { opinion: Opinion; reasons: Reasons } | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const [type, stage] = String(r.stage ?? "").split(".");
  if (!isType(type) || !stage || !isBiz(r.biz) || !isGrade(r.grade)) return null;
  const rates = (r.ratings ?? {}) as Record<string, unknown>;
  if (CRITERIA.some((c) => typeof rates[c] !== "number")) return null;
  // 지난 단계는 유형이 달라도 끝 이름만 본다 (engine 이 고른 유형의 단계로 맞춘다)
  const stage0 = String(r.stage0 ?? "none");
  const shares: Record<string, number> = Object.fromEntries(peopleIds.map((id) => [id, 0]));
  (Array.isArray(r.shares) ? r.shares : []).forEach((s: { p?: unknown; pct?: unknown }) => {
    const id = mask.id(String(s?.p ?? ""));
    if (id && id in shares) shares[id] = num(s?.pct, 0, 100, 0);
  });
  const links: Record<string, number> = {};
  const linkWhy: Record<string, string> = {};
  (Array.isArray(r.links) ? r.links : []).forEach((l: { id?: unknown; strength?: unknown; why?: unknown }) => {
    const id = linkCode.get(String(l?.id ?? "").trim());
    if (!id) return;
    links[id] = Math.round(num(l?.strength, 0, 3, 0));
    linkWhy[id] = mask.show(txt(l?.why));
  });
  const why = (r.why ?? {}) as Record<string, unknown>;
  return {
    opinion: {
      judge, biz: r.biz, type, stage,
      deliver: num(r.deliver, 0, 100, 0), paid: num(r.paid, 0, 100, 0),
      stage0: stage0 === "none" ? "none" : stage0.split(".")[0] === type ? stage0.split(".")[1] : "none",
      deliver0: num(r.deliver0, 0, 100, 0), paid0: num(r.paid0, 0, 100, 0),
      already: num(r.already, 0, 100, 0), counted: r.counted !== false,
      size: Math.round(num(r.size, 0, 7, 1)), keep: num(r.keep, 0, 100, 50),
      ratings: Object.fromEntries(CRITERIA.map((c) => [c, Math.round(num(rates[c], 1, 5, 1))])) as Record<Criterion, number>,
      grade: r.grade, shares, other: num(r.other, 0, 100, 0), links,
    },
    reasons: {
      why: Object.fromEntries(WHY_KEYS.flatMap((k) => (k in why ? [[k, mask.show(txt(why[k]))]] : []))),
      verdict: mask.show(txt(r.verdict)), need: mask.show(txt(r.need)), note: mask.show(txt(r.note)), links: linkWhy,
    },
  };
}
export { makeMask };
