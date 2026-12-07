// ============================================================
//  재무 모듈 타입 — 통합거래장 29열의 ERP 표현
// ------------------------------------------------------------
//  엑셀 통합거래장의 29열 중 9열은 수식 파생이다. 저장하지 않고
//  계산·조인으로 얻는다. 저장하는 것은 "사람이 입력한 값"뿐이다.
//
//    저장  거래일시·계좌카번·거래유형·사업구분·계정3단·거래처·
//          원금액·조정금액·사업장·비고·프로젝트코드 …
//    파생  순금액(= 원금액 − 조정금액), 수입/지출금액(거래유형 분기),
//          별칭·사업장기본값(계좌 조인), 회계코드·부가세·자산·지점
//          (계정 조인), 조회키(계정 4단 경로)
//
//  이렇게 두면 "분류를 고치면 회계코드·부가세가 자동으로 따라온다"는
//  엑셀 VLOOKUP 동작이 조인으로 바뀌어 정합성이 깨지지 않는다.
// ============================================================

/** 거래유형 5종. 손익 집계는 수입·지출만 포함하고 환급은 지출에서 차감한다. */
export const TX_TYPES = ["수입", "지출", "자금거래", "카드대금결제", "환급"] as const;
export type TxType = (typeof TX_TYPES)[number];

/**
 * 손익에 잡히는 거래유형.
 * 자금거래(계좌간 이동)·카드대금결제는 실제 손익이 아니므로 제외한다.
 */
export const PL_TX_TYPES: TxType[] = ["수입", "지출", "환급"];

/** 분류 상태 — 자동분류 엔진이 매긴 확신도 */
export type ClassificationStatus =
  /** 확정. 사람이 승인했거나 규칙이 확실함 */
  | "confirmed"
  /** 제안됨. 근거는 있으나 사람 확인 필요 */
  | "suggested"
  /** 판단 불가. 사람이 직접 분류해야 함 */
  | "needs_review";

export const STATUS_LABEL: Record<ClassificationStatus, string> = {
  confirmed: "확정",
  suggested: "제안됨",
  needs_review: "검토필요",
};

export const STATUS_COLOR: Record<ClassificationStatus, string> = {
  confirmed: "#16a34a",
  suggested: "#f59e0b",
  needs_review: "#e11d48",
};

/** 개인이 먼저 결제한 회사 비용. 카드번호나 프로젝트 없이도 원장에 기록한다. */
export interface ExpenseClaimSource {
  claimId: string;
  payer: string;
  payerKey: string;
  paymentLabel?: string;
  fileName: string;
  rowNo: number;
}

/** 실제 은행 출금 전체를 한 대납 건의 상환으로 연결한다. */
export interface ExpenseReimbursement {
  claimId: string;
  payer: string;
}

/** 거래 1건 */
export interface FinTransaction {
  id: string;

  // ---- 언제 · 어디서 ----
  /** 거래일 `YYYY-MM-DD` */
  date: string;
  /** 원본 거래일시 문자열 (있으면 보존) */
  datetime?: string;
  /** 계좌/카드 뒷 4자리 — 계좌 마스터와 매칭 */
  last4?: string;

  // ---- 무엇 ----
  txType: TxType;
  /** 사업대분류 B2C / B2B / 공용 / 해당없음 */
  bizMajor?: string;
  /** 사업소분류 와우 / 아이디 / 홍대공용 / SMOAT / 조향 … */
  bizMinor?: string;
  /** 계정 3단 */
  acctMajor?: string;
  acctMid?: string;
  acctMinor?: string;
  /** 거래처 */
  vendor?: string;
  /** 계정소분류비고 */
  acctNote?: string;

  // ---- 얼마 ----
  /** 원금액 */
  gross: number;
  /** 조정금액 (환불·부분취소 등). 순금액 = gross − adjust */
  adjust: number;

  // ---- 부가 정보 ----
  /** 사업장. 계좌 마스터 기본값을 쓰되 수기 덮어쓰기 가능 */
  site?: string;
  /** 임직원 개인 사용분 */
  personalUse?: boolean;
  /** 임직원 대납 비용의 출처. personalUse(사적 소비)와 별개다. */
  expenseClaim?: ExpenseClaimSource;
  /** 대납 상환으로 확인한 은행 자금거래. 손익에서 제외하고 현금흐름에만 넣는다. */
  expenseReimbursement?: ExpenseReimbursement;
  projectCode?: string;
  /** 비고 (자유 메모) */
  note?: string;
  /**
   * 사람이 덧붙인 열의 값 (열 id → 문자열).
   * 집계·검증·엑셀 내보내기는 보지 않는다 — 화면에서만 쓰는 메모 칸이다.
   */
  extra?: Record<string, string>;

  // ---- 분류 상태 ----
  status: ClassificationStatus;
  /** 자동분류 근거 — 검토 대기함에서 사람에게 보여준다 */
  classReason?: string;
  /**
   * 자동분류가 마지막으로 붙인 분류의 지문 (relearn.ts 의 engineSigOf).
   * 지금 값과 같으면 「엔진이 붙인 뒤 아무도 안 고친 행」 이라 엔진이 다시
   * 배워 고쳐도 된다. 사람이 계정·사업구분을 하나라도 고치면 어긋나고,
   * 그때부터 엔진은 그 행을 건드리지 않는다. `"hold"` 는 사람이 되돌린 행.
   */
  engineSig?: string;
  /**
   * 자동분류가 마지막으로 쓴 근거의 칸 (trust.ts 의 trustCellOf — `family:r100:n5`).
   * 사람이 사유를 덮어써도 남는다 — 「이 근거가 운영에서 얼마나 맞았나」 를 이것으로 센다.
   */
  engineCell?: string;
  /**
   * 이 입금이 채운 프로젝트 입금 회차 — `프로젝트id:회차id` (receivables.ts).
   * 한 번에 두 회차를 같이 보낸 입금이면 둘 다 들어 있다. 회차 쪽에는 입금일만 남는다.
   */
  receiptOf?: string[];
  /**
   * 단톡방 카드 기록에서 붙은 한 줄 — `[꼬리표] 구매처 / 품목` (card-chat.ts).
   * 명세서의 거래처가 결제대행사일 때 자동분류가 이것을 근거로 삼는다.
   */
  cardMemo?: string;
  /** 그 기록의 열쇠 — 같은 내보내기를 다시 올려도 두 번 붙지 않는다 */
  cardChatId?: string;
  /**
   * 가맹점의 업종 (음식점 · 카페 · 주유소 …) — 모델이 이름을 보고 붙인다 (vendor-kind.ts).
   * 카드 결제에만 있다. 처음 보는 가맹점을 자동분류가 이것으로 짐작한다.
   */
  vendorKind?: string;
  /**
   * 나눈 거래의 묶음 — 원래 거래의 id (finance/split.ts). 한 번에 결제한 것을 프로젝트 ·
   * 사업부별로 여러 줄로 가른 것이다. 조각들의 금액 합이 `splitTotal` 과 같아야 한다.
   */
  splitGroup?: string;
  /** 몇 번째 조각인가 (1부터) · 모두 몇 조각인가 */
  splitNo?: number;
  splitCount?: number;
  /** 나누기 전의 금액 (통장 · 카드에 찍힌 그 숫자) */
  splitTotal?: number;
  /**
   * API 비용 화면이 만든 「오픈라우터 사용량 배분 대체」 짝 줄이면 그달 `YYYY-MM`
   * (finance/api-cost-ledger.ts). 다시 넣을 때 이 표시로 지우고 새로 만든다.
   */
  apiCostAlloc?: string;
  /**
   * 환급 매칭 라벨 (`RF-2607-01`). 엑셀에서는 원거래와 환급 거래가
   * 이 값을 **공유**한다. 1:1 FK 가 아니라 그룹 라벨이므로 그대로 보존한다.
   */
  refundMatchId?: string;

  // ---- 적재 이력 ----
  /** 중복 검사 키 — 같은 파일을 두 번 올려도 중복 적재되지 않는다 */
  dedupHash: string;
  /** 이 거래를 넣은 임포트 배치 */
  importBatchId?: string;
  /**
   * 은행 내역의 거래후 잔액. 계좌번호가 없는 파일(신한 grid)이 어느 계좌인지
   * 가려내는 근거다 — 지난달 마지막 잔액과 이번 파일 첫 거래의 잔액이 이어진다.
   */
  balanceAfter?: number;

  // ---- 문자로 먼저 들어온 거래 (sms-ledger.ts) ----
  /** 통장 · 카드 문자로 먼저 들어온 거래 — 받은 문자함 문서 id. 엑셀과 짝이 맞아도 남는다 */
  smsId?: string;
  /**
   * 문자로만 들어와 아직 월말 엑셀과 짝을 못 맞춘 거래 (잠정). 엑셀 임포트가 짝을 찾으면 빠진다.
   * 임포트 퍼즐은 이 거래로 칸을 채우지 않는다 — 문자만 있다고 그 달 엑셀을 빠뜨리지 않게.
   */
  smsOpen?: boolean;
  /** 엑셀과 짝을 맞춘 때 · 그 임포트 배치 (되돌리기와 상관없게 importBatchId 는 안 쓴다) */
  smsMatchedAt?: number;
  smsMatchBatch?: string;

  createdAt: number;
  updatedAt?: number;
  /** 마지막으로 분류를 고친 사람 (팀원 id) */
  updatedBy?: string;
}

export type FinTransactionInput = Omit<FinTransaction, "id" | "createdAt">;

/** 임포트 배치 1회 */
export interface FinImportBatch {
  id: string;
  /** 원본 파일명 */
  fileName: string;
  /** 적재된 건수 */
  inserted: number;
  /** 중복으로 건너뛴 건수 */
  skipped: number;
  /** 적재한 사람 (팀원 id) */
  byMemberId?: string;
  createdAt: number;
  /** 같은 파일을 다시 대조한 시각 — 기존 거래를 보존한 갱신도 최신 파일로 보인다. */
  updatedAt?: number;
  /** 기존 거래는 유지하고, 원장에 없는 거래만 추가한 안전 갱신. */
  mode?: "append";
  /** 원본 파일의 거래 수. inserted는 이 배치에서 실제 추가한 거래 수다. */
  sourceRows?: number;
  /** 여러 청크로 적재하다 중단되면 같은 파일을 다시 올려 이어간다. */
  complete?: boolean;
  /**
   * 월별 적재 퍼즐의 자리 — 어느 달의 어느 칸을 이 파일이 채웠는가.
   * (`account:4223` · `card:shinhan-card`). 옛 배치(통합거래장 CLI)에는 없다.
   */
  month?: string;
  slotKey?: string;
  adapterId?: string;
  /** 파일이 담은 기간 */
  from?: string;
  to?: string;
  /** 파일에서 읽은 계좌·카드 뒷자리 */
  last4s?: string[];
  /** 적재된 수입·지출 합 (방향을 섞어 더하면 뜻이 없어진다) */
  income?: number;
  expense?: number;
  /**
   * 「이 달 거래 없음」 표시 — 파일 없이 칸을 채운 배치다.
   * 거래가 한 건도 없는 달은 은행이 줄 파일이 없어 칸이 끝내 비어 있었다.
   * 거래를 하나도 달고 있지 않으므로 되돌리면 표시만 사라진다.
   */
  noActivity?: boolean;
}

// ---- 파생 계산 ---------------------------------------------

/** 순금액 = 원금액 − 조정금액. 모든 집계의 기준. */
export function netAmount(t: Pick<FinTransaction, "gross" | "adjust">): number {
  return (t.gross || 0) - (t.adjust || 0);
}

/** 수입금액 — 거래유형이 수입일 때만 순금액, 아니면 0 */
export function incomeAmount(t: FinTransaction): number {
  return t.txType === "수입" ? netAmount(t) : 0;
}

/** 지출금액 — 거래유형이 지출일 때만 순금액, 아니면 0 */
export function expenseAmount(t: FinTransaction): number {
  return t.txType === "지출" ? netAmount(t) : 0;
}

/** 환급액 — 지출에서 차감되는 금액 */
export function refundAmount(t: FinTransaction): number {
  return t.txType === "환급" ? netAmount(t) : 0;
}

/**
 * 거래 한 건의 돈 방향 — 금액 글자색(Money 의 flow)을 정한다.
 * 수입·환급(지출이 되돌아옴)은 들어온 돈, 지출·카드대금결제는 나간 돈,
 * 자금거래(계좌간 이동)는 방향이 없다.
 */
export function txFlow(txType: TxType): "income" | "expense" | undefined {
  if (txType === "수입" || txType === "환급") return "income";
  if (txType === "지출" || txType === "카드대금결제") return "expense";
  return undefined;
}

/** 계정 조회키 `거래유형|대|중|소` — 계정 마스터 조인에 사용 */
export function lookupKeyOf(
  t: Pick<FinTransaction, "txType" | "acctMajor" | "acctMid" | "acctMinor">,
): string {
  return [t.txType, t.acctMajor ?? "", t.acctMid ?? "", t.acctMinor ?? ""].join("|");
}

/**
 * 중복 검사 키.
 *
 * 엑셀의 조회키는 `거래유형|대|중|소` 형태의 **분류 lookup 키**라
 * 같은 분류의 거래 수백 건이 같은 값을 갖는다 — 중복 검사에 쓸 수 없다.
 * 대신 "같은 날, 같은 계좌, 같은 거래처, 같은 금액이면 같은 거래"로 본다.
 * 분류는 나중에 바뀔 수 있으므로 **분류 필드는 넣지 않는다.**
 *
 * ⚠️ 이 값은 유일하지 않다. 같은 날 같은 거래처에 같은 금액이 실제로 두 번
 *    청구되는 일이 있다(2607 장부 실측 4건). 그래서 임포트 중복 판정은
 *    "이 키가 이미 있는가"가 아니라 **"몇 건 있는가"** 를 센다 —
 *    DB 에 2건 있고 파일에 3건이면 1건만 새로 넣는다. 키 하나로
 *    막아버리면 멀쩡한 거래가 조용히 누락된다.
 */
export function dedupHashOf(input: {
  date: string;
  last4?: string;
  vendor?: string;
  gross: number;
  txType: TxType;
}): string {
  const norm = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return [
    input.date,
    norm(input.last4),
    norm(input.vendor),
    Math.round(input.gross || 0),
    input.txType,
  ].join("¦");
}

