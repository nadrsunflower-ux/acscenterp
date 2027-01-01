// ============================================================
//  성과 관리 — 채점 규칙 (숫자와 낱말은 전부 여기)
// ------------------------------------------------------------
//  점수 = 크기 × 품질 × 단계 × 근거 × 이번 달 새 몫 × 감사
//
//  AI 는 「판단」만 한다(크기 눈금 · 품질 1~5점 · 단계 · 근거 등급). 점수와 금액은
//  engine.ts 의 고정식이 낸다. 이 파일의 숫자를 바꾸면 모두의 점수가 바뀌므로, 무엇을 바꾸든
//  아래 RULE_LOG 에 날짜와 함께 한 줄 적는다(「채점 기준」 탭에 그대로 보인다).
//
//  바탕은 2026-12-26 임원 회의에서 같이 본 채점 초안(유형 7 · 관점 5 · 크기 1/3/10/30)이다.
//  이름 · 고객 · 금액 같은 실제 자료는 저장소가 공개라 여기에 두지 않는다 (Firestore 에만).
// ============================================================

/** 심사가 판단하는 기준(지시문 · 뜻풀이)을 바꾸면 올린다 — 열려 있는 달을 다시 심사하게 된다. 계산식만 바꿨으면 그대로 둔다 */
export const RULE_VERSION = "v1";
/** 규칙이 바뀐 기록 — 새것을 위에. 계산식의 숫자만 바꿔도 여기에 적는다 */
export const RULE_LOG: { version: string; date: string; text: string }[] = [
  { version: "v1", date: "2026-12-31", text: "처음 정한 규칙입니다." },
];

// ---- 사업 다섯 -------------------------------------------------
export const BIZ = ["studio", "exp", "smoat", "edu", "etc"] as const;
export type Biz = (typeof BIZ)[number];
export const BIZ_LABEL: Record<Biz, string> = {
  studio: "GL AI 스튜디오",
  exp: "체험형 콘텐츠",
  smoat: "스모트",
  edu: "AI 교육",
  etc: "기타 기여도",
};
/** 좁은 자리에 쓰는 짧은 이름 */
export const BIZ_SHORT: Record<Biz, string> = { studio: "스튜디오", exp: "체험형", smoat: "스모트", edu: "AI 교육", etc: "기타" };
export const BIZ_HINT: Record<Biz, string> = {
  studio: "영상 · 이미지 · 숏폼 · 브랜드 콘텐츠를 만들어 파는 일과 그 영업",
  exp: "향 · 캐리커처 · 포토부스 같은 체험 프로그램과 기기를 행사 · 기관 · 업체에 내는 일과 그 영업",
  smoat: "영어 문제은행 · 듣는 단어장 · 모의고사 같은 교육 서비스",
  edu: "강의 · 교육 과정 · 교육 사이트와 그 홍보",
  etc: "네 사업에 넣기 어려운 일 — AC'SCENT 매장 운영 · 재무 · 회사 전체가 쓰는 ERP · 회사 살림 · 새 브랜드",
};
export const isBiz = (v: unknown): v is Biz => typeof v === "string" && (BIZ as readonly string[]).includes(v);

/**
 * 그래프에서 사람을 가르는 색 — 명단 순서(가나다)대로 고정한다. 팀원 문서의 색은 비슷한 것끼리
 * 겹쳐서 쓰지 않는다. 네 색은 색각 이상 · 흰 바탕 대비를 검사기로 확인했다.
 */
export const EXEC_COLORS = ["#2563eb", "#16a34a", "#0891b2", "#db2777"] as const;

/** 항목마다 거는 돈 (원). 다섯 항목이면 250만 원 */
export const POOL_WON = 500_000;
/** 나눠 주는 최소 단위 (원) */
export const PAY_UNIT = 100;

// ---- 유형과 관점 -----------------------------------------------
export const CRITERIA = ["result", "own", "hard", "carry", "effort"] as const;
export type Criterion = (typeof CRITERIA)[number];
export const CRITERION_LABEL: Record<Criterion, string> = {
  result: "결과",
  own: "직접 해낸 정도",
  hard: "어려움과 새로움",
  carry: "이어지는 값",
  effort: "들인 노력",
};
export const CRITERION_HINT: Record<Criterion, string> = {
  result: "돈 · 고객 · 쓰는 사람처럼 밖에서 확인되는 결과가 얼마나 분명한가",
  own: "외주나 남의 힘이 아니라 우리 손으로 풀어낸 정도",
  hard: "아무나 못 하거나 처음 해 본 일인가",
  carry: "다음 달에도 계속 값을 하는가. 다시 찾아올 거래처가 남은 것도 본다",
  effort: "들어간 정성. 여러 번 검수하고 고쳤거나, 한 달 내내 빠짐없이 이어 간 기록이 있는가",
};

export const TYPES = ["sales", "fund", "cost", "asset", "scout", "trust", "ops"] as const;
export type PerfType = (typeof TYPES)[number];
export const isType = (v: unknown): v is PerfType => typeof v === "string" && (TYPES as readonly string[]).includes(v);

export interface Stage {
  key: string;
  label: string;
  /** 여기까지 왔을 때 인정하는 몫 (0~100) */
  pct: number;
  /** 어디까지 왔으면 이 단계인가 — 심사 셋과 네 사람이 같은 글을 본다 */
  hint: string;
}
export interface TypeRule {
  label: string;
  desc: string;
  /** 다섯 관점의 무게 — 합 100 */
  weights: Record<Criterion, number>;
  stages: Stage[];
  /** 크기를 돈(남는 돈)으로 재는 유형 */
  money: boolean;
}

/**
 * 단계. 매출만은 순서가 아니라 조각의 합이다 — 계약 50 · 수행 30 · 입금 20.
 * 선금을 먼저 받는 계약에서 돈이 들어왔다고 100 을 주면, 석 달 동안 만드는 사람의 몫이 남지 않는다.
 * 확정되기 전의 제안 · 협의 · 신청은 금액이 얼마든 「기회 발굴」 이다. 매출이나 자금으로 적느냐에 따라 같은 일의 점수가 달라지지 않게.
 */
export const SALES_PARTS = { deal: 50, deliver: 30, paid: 20 } as const;

export const TYPE_RULE: Record<PerfType, TypeRule> = {
  sales: {
    label: "매출 · 수주",
    desc: "계약이 확정돼 돈을 버는 일. 계약 · 납품 · 행사",
    weights: { result: 45, own: 25, hard: 10, carry: 10, effort: 10 },
    stages: [{ key: "won", label: "계약 확정", pct: SALES_PARTS.deal, hint: "계약서 · 발주서 · 입금처럼 상대가 확정한 기록이 있음. 매장은 이번 달에 늘어난 매출이 장부나 결제 기록으로 보임" }],
    money: true,
  },
  fund: {
    label: "투자 · 자금 유치",
    desc: "투자 · 지원사업 · 정책자금을 끌어온 일",
    weights: { result: 40, own: 25, hard: 15, carry: 10, effort: 10 },
    stages: [
      { key: "promise", label: "확약 · 선정", pct: 30, hint: "주겠다는 말을 들었거나 선정됨. 협약이나 계약은 아직" },
      { key: "contract", label: "계약 · 협약", pct: 60, hint: "투자 계약서나 협약서를 맺음" },
      { key: "paid", label: "입금", pct: 100, hint: "돈이 통장에 들어옴" },
    ],
    money: true,
  },
  cost: {
    label: "비용 절감 · 조달",
    desc: "나갈 돈을 줄이거나 더 싸게 사는 길을 낸 일",
    weights: { result: 35, own: 20, hard: 20, carry: 20, effort: 5 },
    stages: [
      { key: "found", label: "방법 찾음", pct: 20, hint: "더 싼 길을 찾아 비교까지 마침" },
      { key: "first", label: "한 번 실제로 줄임", pct: 60, hint: "실제로 한 번 덜 낸 기록이 있음" },
      { key: "steady", label: "계속 줄어드는 길", pct: 100, hint: "앞으로도 줄어들게 계약이나 방식을 바꿔 놓음" },
    ],
    money: true,
  },
  asset: {
    label: "자산 구축",
    desc: "우리에게 남아서 계속 쓰이는 제품 · 시스템 · 콘텐츠를 만든 일",
    weights: { result: 20, own: 20, hard: 20, carry: 30, effort: 10 },
    stages: [
      { key: "design", label: "설계", pct: 10, hint: "기획서 · 설계 · 시안까지. 쓸 수 있는 것은 아직 없음" },
      { key: "made", label: "제작 완료", pct: 40, hint: "쓸 수 있게 만들었지만 아직 열지 않음. 확인용으로만 올렸거나, 열었다가 닫았거나, 열려 있어도 더 쓰지 않기로 한 것도 여기. 사내 화면은 아직 아무도 업무에 쓰지 않았으면 여기" },
      { key: "live", label: "실제로 올려서 씀", pct: 60, hint: "쓰려던 사람이 쓸 수 있게 주소 · 매장 · 사내에 올려 두었고, 지금도 열려 있고 계속 쓰거나 보여 줄 것임. 사내 화면은 업무에 쓴 기록이 한 번이라도 있어야 함(저절로 도는 감시 · 수집은 실제 일에 붙여 돌린 기록). 바깥 고객이 쓴 기록은 아직 없음" },
      { key: "used", label: "실제 사용 · 매출", pct: 100, hint: "쓰려던 사람이 실제로 쓰거나 돈을 낸 기록이 있음. 제품과 서비스는 바깥 고객의 주문 · 문의 · 이용 기록(이것을 넣거나 고쳐서 만든 부스 · 화면을 고객이 쓴 것도), 사내 도구는 만든 사람 말고 다른 임원이나 직원이 업무에 계속 쓴 기록, 콘텐츠는 이번 달에 그것을 보고 온 문의 · 예약 · 구매 · 협업 제안 기록 (조회수만으로는 아님)" },
    ],
    money: false,
  },
  scout: {
    label: "기회 발굴",
    desc: "조사 · 영업 준비 · 제안 · 협의로 다음 매출의 길을 연 일. 계약 전이면 금액이 적혀 있어도 여기",
    weights: { result: 15, own: 20, hard: 25, carry: 30, effort: 10 },
    stages: [
      { key: "study", label: "조사 정리", pct: 30, hint: "조사 · 명단 · 제안 자료를 만들었지만, 일을 맡기거나 돈을 낼 쪽에는 아직 전하지 않음 (사내 화면에 담아 둔 것도). 부탁하거나 이어 주는 사람만 보았거나, 돈을 낼 쪽을 만났어도 수량 · 날짜 · 값을 하나도 이야기하지 않은 것도 여기" },
      { key: "sent", label: "제안 · 협의", pct: 60, hint: "일을 맡기거나 돈을 낼 쪽에 제안서 · 견적 · 신청서를 전했거나, 만나거나 통화해 수량 · 날짜 · 값 가운데 하나라도 이야기함" },
      { key: "won", label: "수주 · 매출", pct: 100, hint: "이 일 덕분에 계약이나 매출이 난 기록이 있음" },
    ],
    money: false,
  },
  trust: {
    label: "관계 · 신뢰",
    desc: "돈을 받지 않고 협력처 · 고객 · 투자자를 도와 다음 일을 만든 일. 만든 것이 상대에게 남으면 여기",
    weights: { result: 20, own: 25, hard: 10, carry: 25, effort: 20 },
    stages: [
      { key: "gave", label: "도움을 줌", pct: 50, hint: "도움이 되는 것을 건넸고 상대가 받거나 썼음. 시안을 보고 의견을 준 것도 받은 것" },
      { key: "worked", label: "실제 협력으로 이어짐", pct: 100, hint: "그 덕분에 소개 · 계약 · 돈이 되는 일이 새로 생긴 기록이 있음. 우리끼리 한 말뿐이거나, 건넨 것을 상대가 쓴 것만으로는 아님" },
    ],
    money: false,
  },
  ops: {
    label: "운영 · 반복",
    desc: "정산 · 응대 · 준비 · 정리처럼 빠지면 회사가 서는 일",
    weights: { result: 25, own: 20, hard: 5, carry: 10, effort: 40 },
    stages: [{ key: "done", label: "한 달치 완료", pct: 100, hint: "맡은 일을 그 달 끝까지 해냄. 덜 끝났으면 끝낸 만큼만 크기로 잰다" }],
    money: false,
  },
};

/** 단계를 글로 — 매출은 해낸 만큼과 받은 만큼을 함께 적는다 */
export const stageText = (v: { type: PerfType; stageKey: string; deliver?: number; paid?: number }): string => {
  const label = TYPE_RULE[v.type].stages.find((s) => s.key === v.stageKey)?.label ?? "단계 모름";
  return v.deliver === undefined ? label : `${label} · 수행 ${Math.round(v.deliver)}% · 입금 ${Math.round(v.paid ?? 0)}%`;
};

// ---- 크기 -------------------------------------------------------
/**
 * 크기 눈금 0~7 — 칸이 오를 때마다 약 1.8배. 맨 아래 칸은 자잘한 일의 자리다.
 * 이 칸이 없으면 한 시간짜리 일도 하루치 점수를 받아, 잘게 나눠 올릴수록 이득이 된다.
 */
export const SIZE_POINTS = [0.3, 1, 1.7, 3, 5.5, 10, 17, 30] as const;
export interface SizeStep {
  label: string;
  time: string;
  money: string;
}
/** SIZE_POINTS 와 같은 차례 — 0 번이 맨 아래 칸 */
export const SIZE_STEPS: SizeStep[] = [
  { label: "아주 작음", time: "한두 시간", money: "10만 원 아래" },
  { label: "작음", time: "하루 안팎", money: "밖에 맡기면 30만 원쯤" },
  { label: "작음과 보통 사이", time: "이삼일", money: "100만 원쯤" },
  { label: "보통", time: "한 주 안팎", money: "300만 원쯤" },
  { label: "보통과 큼 사이", time: "두세 주", money: "1,000만 원쯤" },
  { label: "큼", time: "한두 달", money: "3,000만 원쯤" },
  { label: "큼과 아주 큼 사이", time: "서너 달", money: "1억 원쯤" },
  { label: "아주 큼", time: "반년 이상", money: "3억 원쯤" },
];
/** 남는 돈 300만 원이 「보통 3점」 — 돈이 네 배면 점수는 두 배 */
export const MONEY_BASE = 3_000_000;
export const MONEY_MIN = 0.3;
export const MONEY_MAX = 40;

/** 매출 · 자금 · 절감에 적은 금액이 장부나 상대 쪽 문서로 확인되지 않으면 크기는 여기까지 */
export const NO_MONEY_CAP = 5.5;
/** 금액을 아예 적지 않았으면 맨 아래 칸 — 작은 계약의 금액을 비워 두는 편이 유리해지지 않게 */
export const NO_AMOUNT_CAP = 0.3;

/** 한 사람이 맡은 운영은 한 달에 다 합쳐도 크기 여기까지 — 한 달을 꼬박 쓴 일의 크기다 */
export const OPS_MONTH = 10;
/** 단계마다 가질 수 있는 가장 큰 크기 — [이 단계 이상, 천장] 큰 것부터. 운영은 한 건이든 여러 건이든 한 달 치가 천장이다 */
export const SIZE_CAPS: Partial<Record<PerfType, [number, number][]>> = {
  asset: [[100, 30], [0, 10]],
  scout: [[100, 17], [60, 10], [0, 5.5]],
  trust: [[100, 10], [0, 5.5]],
  ops: [[0, OPS_MONTH]],
};
/** 이 유형이 이 단계(0~1)에서 가질 수 있는 가장 큰 크기 */
export const capOf = (type: PerfType, stage: number): number => SIZE_CAPS[type]?.find(([from]) => stage * 100 >= from)?.[1] ?? Infinity;

// ---- 근거 -------------------------------------------------------
export const GRADES = ["A", "B", "C", "D"] as const;
export type Grade = (typeof GRADES)[number];
export const GRADE_FACTOR: Record<Grade, number> = { A: 1, B: 0.85, C: 0.6, D: 0.3 };
export const GRADE_LABEL: Record<Grade, string> = {
  A: "밖에서 확인됨",
  B: "자료가 있음",
  C: "말로만 있음",
  D: "근거와 어긋남",
};
export const GRADE_HINT: Record<Grade, string> = {
  A: "적은 내용을 남이 열어 확인할 수 있다 — 장부의 계약 · 입금, 배포 주소, 어느 저장소의 며칠 기록인지 적힌 것, 제목이나 날짜로 찾을 수 있는 보낸 메일과 상대의 답장, 프로그램이 저절로 남긴 발송 · 메일 기록, 누가 며칠에(며칠부터 며칠까지도) 쓰거나 결제했는지 적힌 기록",
  B: "만든 파일이나 우리가 적은 기록까지만 있다 — 저장소에 두었다는 파일, 장부에 사람이 누른 「보냄」 「심사 중」과 통화 메모, 옮겨 적은 답장, 날짜 없이 합계만 적은 사용 횟수. 만든 것은 보이지만 보냈다 · 썼다는 것은 말뿐인 것, 함께 하지 않은 다른 임원이 맞다고 말한 기록이 있는 것도 여기",
  C: "만든 것도 적어 둔 기록도 볼 수 없고, 당사자의 설명이나 회의에서 한 말뿐이다",
  D: "적은 내용이 근거와 다르다",
};

// ---- 이어진 일 ---------------------------------------------------
/** 도움의 세기(0~3)마다 이어진 성과에서 떼어 주는 몫 */
export const LINK_SHARE = [0, 0.05, 0.12, 0.2] as const;
export const LINK_LABEL = ["아직 확인 안 됨", "거들었음", "뚜렷한 도움", "이 일이 없었으면 안 됐음"] as const;
/** 세기를 가르는 기준 — 심사 셋과 네 사람이 같은 글을 본다 */
export const LINK_HINT = [
  "건넸다는 기록도 사이를 잇는 사람 · 물건도 없거나, 도운 때가 모두 결과보다 뒤이거나, 전부터 있던 창구 · 도구 · 상품을 지나오거나 참고했을 뿐임(이번에 고쳤더라도, 고친 덕에 왔다는 기록이 없으면 여기)",
  "사이에 같은 사람 · 회사 · 물건이 있고 도운 때가 앞서거나 함께 이어졌지만, 얼마나 보탰는지는 「도움이 됐다」는 말뿐이거나 적혀 있지 않음",
  "그 도움이 이 결과에 쓰인 기록이 있음 (그 일 덕에 고객이 왔거나, 그 자료 · 도구로 일했음)",
  "그 일이 없었으면 이 결과도 없었다는 것이 기록으로 보임",
] as const;
/** 한 성과에서 떼어 줄 수 있는 몫의 천장 */
export const LINK_CAP = 0.3;

// ---- 심사 · 감사 --------------------------------------------------
/** 세 심사의 점수가 이 배수 넘게 벌어지면 서로의 이유를 (누군지 모른 채) 읽고 다시 매긴다 */
export const SPREAD_LIMIT = 2.5;
/** 다만 점수 차이가 이만큼도 안 되면 갈린 것으로 보지 않는다 (0.02 점과 0.1 점은 같은 판단이다) */
export const SPREAD_GAP = 0.5;
/** 감사가 한 건에서 깎을 수 있는 최대 (올리지는 못한다) */
export const AUDIT_MAX_CUT = 0.5;
/** 네 사람이 모두 찬성한 조정의 범위 — 점수에 곱하는 배수 */
export const RULING_MAX = 2;
/** 한 성과를 한 달에 바로 심사하는 횟수 — 다 쓴 뒤로는 하루에 한 번. 올린 쪽이 고친 것과 남의 이의를 따로 센다 */
export const REJUDGE_LIMIT = 6;
export const REJUDGE_REST_MS = 24 * 3600_000;
/** 심사 하나가 답하지 못하면 이만큼 쉬고 그 심사만 다시 부른다 — 이 횟수까지 */
export const RETRY_LIMIT = 3;
export const RETRY_REST_MS = 60_000;
/** 한 성과에 쌓을 수 있는 기록과 이의 */
export const ENTRIES_MAX = 300;
export const OBJECTIONS_MAX = 100;

/**
 * 한 사업에 모인 점수가 이만큼은 되어야 걸린 돈을 모두 나눈다 — 모자라면 모인 만큼만.
 * 조용한 사업에 작은 일 하나를 올려 50만 원을 다 가져가지 못하게 한다. 3점은 한 사람이 한두 달 만들어 올린 것,
 * 또는 두세 주 만에 고객이 쓰기 시작한 것쯤이다(다섯 관점이 모두 보통일 때).
 */
export const FULL_POINTS = 3;

export const FLAG_KINDS = ["split", "duplicate", "exaggerated", "baseline", "person", "biz", "link", "prompt"] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];
export const FLAG_LABEL: Record<FlagKind, string> = {
  split: "쪼개 올림",
  duplicate: "겹침",
  exaggerated: "부풀림",
  baseline: "전부터 있던 것",
  person: "빠진 사람 · 몫",
  biz: "사업이 다름",
  link: "이어짐이 약함",
  prompt: "점수를 요구하는 문장",
};
