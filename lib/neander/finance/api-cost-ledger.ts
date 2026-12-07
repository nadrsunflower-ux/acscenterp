// ============================================================
//  API 비용 → 장부 나누기 — 오픈라우터 카드 결제를 키별 사용 비율로 계정에 나눈다 (순수 함수)
// ------------------------------------------------------------
//  오픈라우터는 한 계정에 크레딧을 충전해 여러 키가 같이 쓴다. 장부에 들어오는 것은 카드로 한
//  충전(약 $50씩)뿐이라, 자동분류는 그 결제를 전부 한 계정(서비스개발비 › SMOAT운영비)에 넣는다.
//  실제로는 AI STUDIO R&D · AI STUDIO 일 · B2B 행사 · SMOAT · 아이디 · ERP 가 나눠 쓴다.
//
//  나누는 법은 2026-07 장부를 손으로 정리할 때 쓴 방식 그대로다 — 카드 결제 줄은 건드리지 않고
//  (카드 명세서와 맞아야 한다), 그달 말일에 「OpenRouter 사용량 배분 대체」 짝 줄을 둔다.
//    · 결제가 있는 계정에서 빼는 줄 (대 · 음수)
//    · 실제로 쓴 곳의 계정에 넣는 줄 (차 · 양수)
//  짝 줄의 합은 늘 0 이다 — 그달 오픈라우터 지출 합계는 그대로고 계정 사이만 옮긴다.
//
//  비율은 API 비용 화면의 붙일 곳(키 기본 + 시간 구간)으로 센 그달(한국 날짜) 사용액이다.
//  붙일 곳을 안 정한 사용분은 옮기지 않는다 — 결제가 있던 계정에 그대로 남는다.
//  충전 시점과 쓴 시점이 달라 달마다 결제 합과 사용액이 꼭 같지는 않다. 그래서 금액이 아니라
//  **비율**로 그달 결제 합계를 나눈다.
//
//  짝 줄은 다시 넣을 때 통째로 지우고 새로 만든다 (apiCostAlloc = 그달). 카드 명세서가 늦게
//  들어와 결제가 늘면 다시 넣으면 된다. 짝 줄의 결제수단 뒷자리는 그달 결제를 가장 많이 한
//  카드로 둔다 — 카드 결제와 같이 「현금흐름」 기준에서 빠지게(카드 지출은 대금 결제 때 나간다).
// ============================================================

import { netAmount, type FinTransaction } from "./types";
import type { ApiCostRow, ApiTarget } from "./api-cost";

// ---- 장부 칸 ------------------------------------------------------

/** 장부의 한 칸 — 계정 3단 + 사업구분 + 프로젝트 코드 */
export interface LedgerClass {
  acctMajor: string;
  acctMid: string;
  acctMinor: string;
  bizMajor: string;
  bizMinor: string;
  projectCode?: string;
}

export const ledgerClassKey = (c: LedgerClass) =>
  [c.acctMajor, c.acctMid, c.acctMinor, c.bizMajor, c.bizMinor, (c.projectCode ?? "").trim()].join("|");

export const ledgerClassLabel = (c: LedgerClass) =>
  `${c.acctMid} › ${c.acctMinor} · ${c.bizMajor}|${c.bizMinor}${c.projectCode ? ` · ${c.projectCode}` : ""}`;

/** 재무 프로젝트가 장부에서 어느 묶음인가 — 프로젝트마다 API 비용 화면에서 고른다 */
export type ApiLedgerGroup = "rnd" | "studio" | "b2b";
export const API_LEDGER_GROUPS: ApiLedgerGroup[] = ["rnd", "studio", "b2b"];
export const API_LEDGER_GROUP_LABEL: Record<ApiLedgerGroup, string> = {
  rnd: "R&D",
  studio: "AI STUDIO",
  b2b: "B2B 행사",
};
export const isLedgerGroup = (v: unknown): v is ApiLedgerGroup => typeof v === "string" && (API_LEDGER_GROUPS as string[]).includes(v);
/** 고르지 않은 재무 프로젝트 — 대부분이 B2B 행사다 */
export const DEFAULT_LEDGER_GROUP: ApiLedgerGroup = "b2b";

/** 2026-12-07 사용자 결정 — RND 아래 새 소분류 */
export const RND_ACCOUNT = { acctMajor: "제품개발운영비", acctMid: "RND", acctMinor: "AI생성비" } as const;
/** 외부 API 호출 — 아이디 · ERP · AI STUDIO 일 · B2B 행사 */
export const API_ACCOUNT = { acctMajor: "서비스개발비", acctMid: "외부연동API비", acctMinor: "API사용료" } as const;
/** SMOAT 운영 — 자동분류가 오픈라우터 결제를 넣어 온 칸 */
export const SMOAT_ACCOUNT = { acctMajor: "서비스개발비", acctMid: "SMOAT운영비", acctMinor: "툴구독비" } as const;
/** AI STUDIO 사업구분 (2026-12-07 새로) */
export const STUDIO_BIZ = { bizMajor: "B2B", bizMinor: "AI스튜디오" } as const;

export interface LedgerClassContext {
  /** 재무 프로젝트 id → 코드 */
  projectCode: (id: string) => string | undefined;
  /** 재무 프로젝트 id → 장부 묶음 (없으면 DEFAULT_LEDGER_GROUP) */
  groups: Record<string, ApiLedgerGroup>;
}

/** 붙일 곳 → 장부 칸. 안 정한 것은 null (옮기지 않는다) */
export function ledgerClassOf(target: ApiTarget | null, ctx: LedgerClassContext): LedgerClass | null {
  if (!target) return null;
  switch (target.kind) {
    case "common":
      return { ...API_ACCOUNT, bizMajor: "공용", bizMinor: "공용" };
    case "studio":
      return { ...API_ACCOUNT, ...STUDIO_BIZ };
    case "biz": {
      const i = target.id.indexOf("|");
      const bizMajor = target.id.slice(0, i);
      const bizMinor = target.id.slice(i + 1);
      if (i <= 0 || !bizMinor) return null;
      if (bizMinor === "SMOAT") return { ...SMOAT_ACCOUNT, bizMajor, bizMinor };
      return { ...API_ACCOUNT, bizMajor, bizMinor };
    }
    case "fin": {
      const code = ctx.projectCode(target.id)?.trim() || undefined;
      const group = ctx.groups[target.id] ?? DEFAULT_LEDGER_GROUP;
      const withCode = (c: LedgerClass): LedgerClass => (code ? { ...c, projectCode: code } : c);
      if (group === "rnd") return withCode({ ...RND_ACCOUNT, bizMajor: "공용", bizMinor: "공용" });
      if (group === "studio") return withCode({ ...API_ACCOUNT, ...STUDIO_BIZ });
      return withCode({ ...API_ACCOUNT, bizMajor: "B2B", bizMinor: "기타" });
    }
  }
}

// ---- 그달 장부 줄 고르기 --------------------------------------------

/** 짝 줄의 거래처 — 카드 결제(OPENROUTER, INC)와 이름을 달리해 자동분류 이력 · 구독 집계에 섞이지 않게 */
export const API_LEDGER_VENDOR = "오픈라우터 사용량 배분";
export const API_LEDGER_REASON = "API 비용 화면의 키별 사용 비율로 나눔";

const OPENROUTER_RE = /openrouter/i;

/** 이 거래가 오픈라우터 결제(또는 예전에 손으로 넣은 배분 줄)인가 — 새로 만든 짝 줄은 빠진다 */
export function isOpenRouterCharge(t: Pick<FinTransaction, "vendor" | "txType" | "apiCostAlloc">): boolean {
  if (t.apiCostAlloc) return false;
  if (t.txType !== "지출" && t.txType !== "환급") return false;
  return OPENROUTER_RE.test(t.vendor ?? "");
}

const signed = (t: Pick<FinTransaction, "gross" | "adjust" | "txType">) => (t.txType === "환급" ? -netAmount(t) : netAmount(t));

export const monthOfDate = (d: string) => d.slice(0, 7);
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const monthLabel = (m: string) => `${Number(m.slice(5, 7))}월`;

// ---- 나누기 계획 ------------------------------------------------------

export interface LedgerShare {
  key: string;
  cls: LedgerClass;
  /** 그달 이 칸에 붙은 사용액 */
  usd: number;
  /** 이 칸이 가져야 할 결제 몫 (원) */
  want: number;
  /** 지금 장부에서 이 칸에 있는 오픈라우터 결제 (원) */
  held: number;
  /** 짝 줄로 옮길 돈 = want − held */
  delta: number;
}

export interface LedgerPlan {
  month: string;
  /** 그달 오픈라우터 결제 합계 (원) */
  pool: number;
  /** 결제 건수 */
  charges: number;
  /** 그달 사용액 전체 · 그중 붙일 곳을 안 정한 몫 */
  usd: number;
  unassignedUsd: number;
  /** 사용이 끝나지 않은 날(오늘)이 들어 있다 */
  partial: boolean;
  shares: LedgerShare[];
  /** 짝 줄의 결제수단 뒷자리 — 그달 결제를 가장 많이 한 카드 */
  last4?: string;
  /** 나눌 수 없는 까닭 (결제 · 사용이 없음) */
  blocked?: string;
}

/** 반올림 나머지는 가장 큰 칸에 — 합이 꼭 pool 이 되게 */
function roundTo(pool: number, weights: Map<string, number>): Map<string, number> {
  const total = [...weights.values()].reduce((s, w) => s + w, 0);
  const out = new Map<string, number>();
  if (total <= 0) return out;
  let sum = 0;
  let big = "";
  for (const [k, w] of weights) {
    const v = Math.round((pool * w) / total);
    out.set(k, v);
    sum += v;
    if (!big || w > (weights.get(big) ?? 0)) big = k;
  }
  if (big && sum !== pool) out.set(big, (out.get(big) ?? 0) + pool - sum);
  return out;
}

/**
 * 그달 나누기 계획.
 *   rows — costRows 결과 (아무 기간이나, 그달 것만 골라 쓴다)
 *   transactions — 장부 (그달 오픈라우터 결제만 골라 쓴다. 이미 넣은 짝 줄은 무시)
 */
export function planLedgerMonth(
  month: string,
  rows: Pick<ApiCostRow, "date" | "usd" | "target" | "partial">[],
  transactions: FinTransaction[],
  ctx: LedgerClassContext,
): LedgerPlan {
  const charges = transactions.filter((t) => monthOfDate(t.date) === month && isOpenRouterCharge(t));
  const pool = charges.reduce((s, t) => s + signed(t), 0);

  // 지금 장부의 칸별 결제
  const classes = new Map<string, LedgerClass>();
  const held = new Map<string, number>();
  const byCard = new Map<string, number>();
  for (const t of charges) {
    const cls: LedgerClass = {
      acctMajor: t.acctMajor ?? "",
      acctMid: t.acctMid ?? "",
      acctMinor: t.acctMinor ?? "",
      bizMajor: t.bizMajor ?? "",
      bizMinor: t.bizMinor ?? "",
      ...(t.projectCode?.trim() ? { projectCode: t.projectCode.trim() } : {}),
    };
    const k = ledgerClassKey(cls);
    classes.set(k, cls);
    held.set(k, (held.get(k) ?? 0) + signed(t));
    if (t.last4 && t.txType === "지출") byCard.set(t.last4, (byCard.get(t.last4) ?? 0) + netAmount(t));
  }
  const last4 = [...byCard.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  // 그달 사용액 → 칸
  const usdBy = new Map<string, number>();
  let usd = 0;
  let unassignedUsd = 0;
  let partial = false;
  for (const r of rows) {
    if (monthOfDate(r.date) !== month || !(r.usd > 0)) continue;
    usd += r.usd;
    if (r.partial) partial = true;
    const cls = ledgerClassOf(r.target, ctx);
    if (!cls) {
      unassignedUsd += r.usd;
      continue;
    }
    const k = ledgerClassKey(cls);
    classes.set(k, cls);
    usdBy.set(k, (usdBy.get(k) ?? 0) + r.usd);
  }

  const base: Omit<LedgerPlan, "shares"> = { month, pool, charges: charges.length, usd, unassignedUsd, partial, ...(last4 ? { last4 } : {}) };
  const list = (want: Map<string, number>): LedgerShare[] =>
    [...classes.entries()]
      .map(([key, cls]) => {
        const w = want.get(key) ?? 0;
        const h = held.get(key) ?? 0;
        return { key, cls, usd: usdBy.get(key) ?? 0, want: w, held: h, delta: w - h };
      })
      .sort((a, b) => b.want - a.want || b.held - a.held);

  if (pool <= 0) return { ...base, shares: list(held), blocked: "그달 장부에 오픈라우터 결제가 없습니다." };
  if (usd <= 0) return { ...base, shares: list(held), blocked: "그달 오픈라우터 사용 기록이 없습니다." };

  // 각 칸의 몫 = 정한 사용 비율 + (안 정한 몫은 결제가 있던 칸에 그 비율대로 남긴다)
  const weights = new Map<string, number>();
  for (const [k, u] of usdBy) weights.set(k, u / usd);
  const heldPos = [...held.entries()].filter(([, v]) => v > 0);
  const heldSum = heldPos.reduce((s, [, v]) => s + v, 0);
  if (unassignedUsd > 0 && heldSum > 0) {
    for (const [k, v] of heldPos) weights.set(k, (weights.get(k) ?? 0) + (unassignedUsd / usd) * (v / heldSum));
  }
  return { ...base, shares: list(roundTo(pool, weights)) };
}

// ---- 짝 줄 ------------------------------------------------------

/** 장부에 새로 쓸 짝 줄 (id · createdAt 은 서버가) */
export type LedgerAllocRow = Omit<FinTransaction, "id" | "createdAt"> & { apiCostAlloc: string };

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const usd2 = (n: number) => `$${n.toFixed(2)}`;

export function ledgerRows(plan: LedgerPlan): LedgerAllocRow[] {
  if (plan.blocked) return [];
  const date = monthEnd(plan.month);
  const m = monthLabel(plan.month);
  return plan.shares
    .filter((s) => s.delta !== 0)
    .map((s) => {
      const share = plan.usd > 0 ? (s.usd / plan.usd) * 100 : 0;
      const note =
        s.delta > 0
          ? `${m} 오픈라우터 결제 ${won(plan.pool)}(${plan.charges}건)을 키별 사용 비율로 나눈 몫 — 이 칸 사용 ${usd2(s.usd)} / 전체 ${usd2(plan.usd)} (${share.toFixed(1)}%)`
          : `${m} 오픈라우터 결제 중 이 칸이 실제로 쓰지 않은 몫을 빼는 줄 — 이 칸 사용 ${usd2(s.usd)} / 전체 ${usd2(plan.usd)} (${share.toFixed(1)}%)`;
      return {
        date,
        datetime: `${date.replace(/-/g, ".")} 23:59:00`,
        ...(plan.last4 ? { last4: plan.last4 } : {}),
        txType: "지출",
        acctMajor: s.cls.acctMajor,
        acctMid: s.cls.acctMid,
        acctMinor: s.cls.acctMinor,
        bizMajor: s.cls.bizMajor,
        bizMinor: s.cls.bizMinor,
        ...(s.cls.projectCode ? { projectCode: s.cls.projectCode } : {}),
        vendor: API_LEDGER_VENDOR,
        acctNote: `OpenRouter 사용량 배분 대체(${s.delta > 0 ? "차" : "대"})`,
        gross: s.delta,
        adjust: 0,
        site: "네안데르",
        note,
        status: "confirmed",
        classReason: API_LEDGER_REASON,
        dedupHash: `api-alloc¦${plan.month}¦${s.key}`,
        apiCostAlloc: plan.month,
      } as LedgerAllocRow;
    });
}

/** 장부 줄 → 칸 열쇠 */
const rowClassKey = (t: Pick<FinTransaction, "acctMajor" | "acctMid" | "acctMinor" | "bizMajor" | "bizMinor" | "projectCode">) =>
  ledgerClassKey({
    acctMajor: t.acctMajor ?? "",
    acctMid: t.acctMid ?? "",
    acctMinor: t.acctMinor ?? "",
    bizMajor: t.bizMajor ?? "",
    bizMinor: t.bizMinor ?? "",
    projectCode: t.projectCode,
  });

/**
 * 넣어 둔 짝 줄이 지금 계획과 같은가 — 칸 · 금액이 하나라도 다르면 「바뀜」.
 * 화면에는 dedupHash 가 내려오지 않으니 칸(계정 · 사업구분 · 코드)으로 맞춘다.
 */
export function ledgerRowsMatch(plan: LedgerPlan, existing: Pick<FinTransaction, "acctMajor" | "acctMid" | "acctMinor" | "bizMajor" | "bizMinor" | "projectCode" | "gross">[]): boolean {
  const want = ledgerRows(plan);
  if (want.length !== existing.length) return false;
  const have = new Map<string, number>();
  for (const t of existing) have.set(rowClassKey(t), (have.get(rowClassKey(t)) ?? 0) + t.gross);
  return want.every((r) => have.get(rowClassKey(r)) === r.gross);
}
