// ============================================================
//  성과 관리 — 자료 모양 (서버 · 화면이 같이 쓴다)
// ------------------------------------------------------------
//  채점하는 단위는 「등록 한 번」이 아니라 「성과 한 건」이다. 같은 일을 여러 번 적으면
//  새 성과가 되는 것이 아니라 그 성과의 기록(entries)에 쌓이고, 심사는 쌓인 전체를 다시 본다.
//  계산은 engine.ts, 숫자와 낱말은 rules.ts, 받은 값 다듬기는 tidy.ts.
// ============================================================
import { GRADES, REJUDGE_LIMIT, REJUDGE_REST_MS, type Biz, type Criterion, type FlagKind, type Grade, type PerfType } from "./rules";
import type { Settlement } from "./engine";

/** 임원 한 사람 — id 는 팀원 문서 id */
export interface Exec {
  id: string;
  name: string;
  color: string;
}
export interface PersonPart {
  id: string;
  /** 이 사람이 구체적으로 한 일 */
  did: string;
  /** 등록할 때 적은 몫 (0~100) */
  claim: number;
  /** 올린 사람이 적은 것이 아니라 본인이 스스로 들어왔다(「나도 함께 했습니다」 나 덧붙이기로) — 본인만 뺄 수 있다 */
  joined?: true;
}
/** 수량 — 첫 줄이 대표 수량이다 (이미 있던 몫을 이것으로 잰다) */
export interface Qty {
  label: string;
  before: number;
  after: number;
  unit: string;
  source?: string;
}
export interface PerfMoney {
  /** 공급가 (원, 부가세 제외). 아직 확정이 아니면 예상액 */
  amount: number;
  note?: string;
  /** ERP 프로젝트 문서 id — 있으면 계약액 · 원가 · 입금은 거기서 읽는다 */
  projectId?: string;
}
export interface Evidence {
  id: string;
  label: string;
  url?: string;
  note?: string;
  /** 이 근거를 나중에 더하거나 고친 임원 — 조사한 쪽이 열어 본 것과 가른다 */
  by?: string;
}
/** 덧붙인 기록 — 같은 성과에 나중에 더한 일 */
export interface Entry {
  id: string;
  month: string;
  at: number;
  by: string;
  /** 이 일을 한 사람 — 적은 사람과 다를 수 있다 */
  who?: string[];
  text: string;
}
export type ObjectionKind = "fact" | "share" | "before" | "overlap" | "missing";
export const OBJECTION_LABEL: Record<ObjectionKind, string> = {
  fact: "사실과 다릅니다",
  share: "몫이 다릅니다",
  before: "전부터 있던 것입니다",
  overlap: "다른 성과와 겹칩니다",
  missing: "빠진 사람 · 일이 있습니다",
};
export interface Objection {
  id: string;
  month: string;
  at: number;
  by: string;
  kind: ObjectionKind;
  text: string;
  status: "open" | "judged";
  /** 다시 심사하기 전 · 뒤 점수 */
  before?: number;
  after?: number;
}

/** 사람의 판정 — 네 사람이 모두 찬성했을 때만 AI 의 점수보다 앞선다 */
export interface Ruling {
  id: string;
  month: string;
  at: number;
  by: string;
  /** 점수에 곱하는 배수 0~2 */
  factor: number;
  reason: string;
  approvals: Record<string, number>;
}

/** 심사 AI 한 곳의 판단 — 숫자만. 이유 글은 심사 기록 문서에 따로 둔다 */
export interface Opinion {
  judge: string;
  biz: Biz;
  type: PerfType;
  /** 지금 단계 (rules 의 stage key). 매출은 won 하나뿐이다 */
  stage: string;
  /** 매출만 — 수행 · 입금이 얼마나 끝났나 (0~100) */
  deliver: number;
  paid: number;
  /** 지난달 말의 단계 — 없었으면 none */
  stage0: string;
  deliver0: number;
  paid0: number;
  /** 지금 전체를 100 으로 볼 때 이번 달 전에 이미 있던 몫 */
  already: number;
  /** 맨 위 수량이 이 일의 양을 그대로 나타내나 — 아니면 이미 있던 몫을 수로 재지 않는다 */
  counted?: boolean;
  /** 크기 눈금 0~7 */
  size: number;
  /** 금액 가운데 회사에 남는 몫 (0~100) */
  keep: number;
  ratings: Record<Criterion, number>;
  grade: Grade;
  shares: Record<string, number>;
  other: number;
  links: Record<string, number>;
}
/** ERP 장부 · 지난달 마감에서 코드가 읽은 사실 — 심사 AI 의 판단보다 앞선다 */
export interface Facts {
  amount?: number;
  /** 원가가 적혀 있을 때만: 1 − 원가 ÷ 수입 */
  keepRate?: number;
  /** 끝난 일이라 원가가 다 적혔다 — 아니면 앞으로 더 나갈 돈을 심사가 본다(둘 중 낮은 쪽) */
  keepFinal?: boolean;
  /** 이 달 말까지 계약됐나 · 끝났나 — 장부로 알 수 없으면 비운다 */
  signed?: boolean;
  done?: boolean;
  paidPct?: number;
  qty?: Qty[];
  /** 지난달 마감 때 인정한 유형과 단계(0~1) — 유형이 같을 때만 견준다 */
  prev?: { type: PerfType; stage: number };
  /** 매달 요금을 받는 구독 — amount 와 paidPct 는 이 달 것이고, 지난달과 이어서 재지 않는다 */
  monthly?: boolean;
  /** 구독이 끝난 뒤 마지막 요금이 늦게 들어왔다 — 입금 몫만 센다 */
  tail?: boolean;
  /** 이 달 요금을 다 받고도 더 들어온 밀린 요금 — 이 달 요금의 몇 배인가. 그만큼 입금 몫을 더 센다 */
  late?: number;
  /** 구독 — 이 달 말까지 받은 요금을 모두 더한 것(공급가). 다음 달은 이것을 넘어선 만큼만 센다 */
  fees?: number;
  /** 이 달에 적은 내용도 덧붙인 기록도 없다 — 돈으로 재는 것 말고는 새로 셀 것이 없다 */
  idle?: boolean;
}

export interface Verdict {
  biz: Biz;
  type: PerfType;
  /** 크기 점수 */
  size: number;
  sizeFrom: "money" | "judges";
  capped: boolean;
  netWon?: number;
  keepPct?: number;
  ratings: Record<Criterion, number>;
  quality: number;
  stage: number;
  stageKey: string;
  deliver?: number;
  paid?: number;
  /** 매달 받는 구독이라 이 달 요금만 쟀다 */
  monthly?: boolean;
  /** 밀린 요금이 함께 들어와 입금 몫을 더 센 배수 */
  late?: number;
  /** 구독 — 이 달 말까지 받은 요금을 모두 더한 것 */
  fees?: number;
  grade: Grade;
  /** 이번 달 전에 더 높은 단계까지 가 있었으면 그 단계 — 다음 달에 되돌아온 것을 「올랐다」 고 세지 않게 */
  held?: number;
  /** 이번 달 전에 이미 있던 몫 (0~1) */
  already: number;
  alreadyFrom: "none" | "stage" | "qty" | "judges" | "idle";
  /** 지난달에 심사한 성과인데 이번 달에 더한 것만 떼어 쟀다 */
  added?: boolean;
  shares: Record<string, number>;
  other: number;
  links: Record<string, number>;
  /** 심사마다 따로 계산했을 때의 점수 */
  solo: Record<string, number>;
  spread: number;
}

export interface Flag {
  id: string;
  kind: FlagKind;
  itemIds: string[];
  /** 깎은 비율 0~0.5 — 0 이면 알림만 */
  cut: number;
  reason: string;
  ask?: string;
  /** 이것을 짚은 감사 (panel.ts 의 AUDITORS) */
  by?: string[];
  /** 묶은 지적에서 둘 이상이 함께 짚은 짝 ("번호|번호") — 모든 짝을 함께 짚었으면 비어 있다 */
  ties?: string[];
  at: number;
}
/** 감사 한 곳이 누구의 PC 에서 답했고 한 달 전체를 어떻게 보았나 */
export interface AuditVoice {
  key: string;
  model: string;
  by?: string;
  note: string;
}

export interface MonthState {
  verdict: Verdict;
  opinions: Opinion[];
  judgedAt: number;
  /** 저장한 차례(head.rev) — 감사가 이 심사까지 보았는지 이것으로 견준다. 시각으로 견주면 저장하는 사이에 시작한 감사가 본 것으로 잡힌다 */
  seq?: number;
  /** 심사할 때 본 내용의 지문 — 그대로면 다시 심사하지 않는다(점수가 잘 나올 때까지 다시 돌리지 못하게) */
  input?: number;
  /** 그 가운데 올린 쪽이 적은 것과, 남의 이의 · 이어진 일에서 온 것 */
  own?: number;
  rest?: number;
  judgementId: string;
  rounds: number;
  rule: string;
  judgeCount: number;
  /** 심사한 횟수를 까닭별로 — 한쪽이 다 써도 다른 쪽은 막히지 않는다 */
  turns?: { own: number; rest: number };
  /** 답하지 못한 심사와, 그 심사를 다시 부른 횟수 */
  missing?: string[];
  asks?: number;
  /** 심사할 때 장부가 「계약됨」 「완료」 였나 — 그 뒤 계약이 되면 유형부터 다시 봐야 한다 */
  signed?: boolean;
  done?: boolean;
  /** 이 달에 심사한 것이 아니라 지난 판단에 새 장부를 넣은 것이면, 그 판단을 한 달. 이 달에 이은 도움의 세기만 새로 물었을 때도 그대로 남는다 */
  from?: string;
}
export type JobStep = "queued" | "read" | "judge" | "talk" | "count" | "failed";
/** 한 성과의 한 달을 심사하는 자리 (server/jobs.ts) */
export interface Job {
  step: JobStep;
  month: string;
  startedAt: number;
  updatedAt: number;
  /** 답을 낸 심사 */
  done: string[];
  error?: string;
  /** 이때부터 부를 수 있다 — 바로 심사하는 횟수를 다 썼거나, 답하지 못한 심사를 잠깐 쉬었다 부를 때 */
  until?: number;
  /** 이 심사를 부를 수 있는 PC 가 켜지면 그 심사만 부른다 — 점수는 답한 둘로 이미 냈다 */
  need?: string[];
  /** 심사하던 서버가 소식 없이 끊긴 횟수 */
  broke?: number;
  /** 도는 심사의 번호 — 이 번호를 가진 심사만 진행과 결과를 적는다 */
  run?: string;
  /** 도는 사이에 내용 · 이의 · 이어진 일이 바뀌었다 — 끝나면 줄에 다시 선다 */
  again?: true;
}
/** 사람이 적는 내용 */
export interface ItemInput {
  title: string;
  summary: string;
  biz: Biz;
  type: PerfType;
  /** 묶음 이름 — 어느 계약 · 어느 산출물의 일인가. 이름이 같으면 합쳐서 한 번에 잰다 (bundle.ts) */
  root: string;
  rootLabel: string;
  start?: string;
  end?: string;
  people: PersonPart[];
  /** 네 사람 밖(직원 · 외주 · 협력사)이 한 몫 */
  other: number;
  /** 네 사람 밖에서 누가 무엇을 했나 */
  otherWho?: string;
  qty: Qty[];
  money?: PerfMoney;
  baseline?: string;
  evidence: Evidence[];
}
/** 달마다 따로 보관하는 내용 (content.ts) */
export interface ItemBody extends ItemInput {
  /** 적힌 내용과 몫이 맞다고 확인한 사람 → 시각 */
  confirms: Record<string, number>;
}
export interface PerfItem extends ItemBody {
  id: string;
  no: number;
  /** 처음 올린 달 */
  month: string;
  /** 지금 칸에 적힌 내용의 달 — 없으면 처음 올린 달 */
  at?: string;
  /** 그 앞 달들의 내용 */
  past?: Record<string, ItemBody>;
  /** 앞 달에 이미 셈한 장부의 계약 — 저장하지 않고 itemAt 이 채운다 */
  bound?: string;
  entries: Entry[];
  objections: Objection[];
  rulings?: Ruling[];
  source: "self" | "survey";
  /** 클로드 코드로 올렸으면 원고의 몇째 줄이었나 (원고 번호:줄) */
  from?: string;
  /** 조사한 쪽이 함께 한 사람에게 묻는 말 */
  ask?: string;
  /** 물음에 답한 사람 → 시각 */
  answered?: Record<string, number>;
  /** 함께 하지 않은 임원이 내용과 근거를 보았다 — 점수에는 넣지 않고, 본 내용의 지문을 함께 적는다. 저장할 때는 「2026-12:사람」 처럼 달마다 따로 두고, 화면에는 그 달 것만 사람마다 온다 */
  seen?: Record<string, { at: number; print: number }>;
  /** 한 번이라도 내용과 몫이 맞다고 확인한 사람 → 시각. 내용이 바뀌면 확인(confirms)은 비지만 이것은 남는다 — 그 이름은 본인만 뺀다 */
  vouched?: Record<string, number>;
  /** 조사한 쪽이 적은 것을 사람이 처음 고친 달 */
  mended?: string;
  /** 올린 사람이 이름을 뺀 임원 — 본인에게 알려 다시 들어올 수 있게 한다 */
  dropped?: Record<string, { at: number; by: string; did: string }>;
  months: Record<string, MonthState>;
  /** 심사 자리 — 달마다 따로 */
  jobs?: Record<string, Job>;
  /** 보는 달의 심사 자리 — 저장하지 않고 itemAt 이 채운다 */
  job?: Job;
  createdAt: number;
  createdBy: string;
  updatedAt: number;
  void?: { at: number; by: string; reason: string };
}
/** 이어진 일 — from 이 to 를 도왔다. to 가 아직 없으면 toText 만 */
export interface PerfLink {
  id: string;
  from: string;
  to?: string;
  toText?: string;
  /** 사이에 있는 사람 · 회사 */
  via?: string;
  how: string;
  proof?: string;
  /** 이은 달 — 그 앞 달에는 없던 것으로 본다 */
  month?: string;
  /** 여기까지만 — 앞 달부터 있던 것을 나중 달에 지웠을 때 */
  until?: string;
  createdAt: number;
  createdBy: string;
}
export interface MonthDoc {
  month: string;
  status: "open" | "closed";
  pools: Record<Biz, number>;
  consents: Record<string, { at: number; digest: string }>;
  /** 감사 셋 가운데 둘 이상이 함께 짚은 것 — 이것만 점수에 들어간다 */
  flags: Flag[];
  /** 한 곳만 짚은 것 — 보이기만 하고 점수에는 넣지 않는다 */
  lone?: Flag[];
  auditAt?: number;
  /** 감사가 자료를 읽기 시작한 차례(head.rev) — 이보다 뒤에 저장된 심사는 아직 감사가 보지 않은 것이다 */
  auditSeq?: number;
  /** 마지막 감사에 답한 감사들 */
  auditors?: AuditVoice[];
  /** 연습 달 — 심사도 계산도 똑같이 하고 지급만 하지 않는다 */
  trial?: boolean;
  /** 이 달 화면 맨 위에 띄우는 알림 (자료를 어떻게 모았는지 등) */
  notice?: string;
  closed?: ClosedMonth;
}
export interface ClosedMonth {
  at: number;
  rule: string;
  /** 그때의 계산식 판 — 규칙 이력(RULE_LOG)의 맨 위 줄이 몇 번째인가. 나중에 식을 고치면 지난 달을 새 식으로 다시 계산해 견주지 않는다 */
  formula?: number;
  won: Record<string, number>;
  byBiz: Record<Biz, Record<string, number>>;
  points: Record<string, number>;
  /** 다음 달이 이어서 재는 값 — 지금까지의 모든 성과 */
  items: Record<string, CarriedItem>;
  /** 확정할 때 화면에 있던 계산 전체와 그때의 장부 — 나중에 식을 고쳐도 그대로 보인다 */
  settlement?: Settlement;
  books?: Record<string, unknown>;
}
/** 그 달까지 센 것 — 다음 달에 같은 것을 두 번 세지 않게 넘긴다 */
export interface CarriedItem {
  root: string;
  /** 장부의 계약 (ERP 프로젝트) — 다음 달에 새 이름으로 올려도 알아본다 */
  deal?: string;
  type: PerfType;
  /** 그때 전체의 점수 */
  full: number;
  /** 돈으로 잰 적이 있으면 그때까지 인정한 가장 큰 점수 — 깨진 계약을 다시 맺어도 두 번 세지 않게 */
  money?: number;
  stage: number;
  /** 매출만 — 그때까지 받은 돈의 비율. 다음 달 장부가 이보다 나아가면 그만큼만 더 센다 */
  paid?: number;
  /** 구독만 — 그때까지 센 요금을 모두 더한 것. 앞 달을 확정한 뒤에 앞 달 날짜로 적은 입금도 다음 달이 이것으로 알아본다 */
  fees?: number;
  /** 제안으로 센 점수 가운데 아직 어느 계약에도 합치지 않은 것 */
  open?: number;
  /** 계약에 합친 제안 가운데 그 계약을 다 끝낸 값보다 큰 몫 — 견본만 한 계약 뒤에 같은 이름의 본 계약이 오면 거기서 마저 뺀다 */
  spare?: number;
  /** 어느 계약에 딸려 얼마를 셌나 (계약 성과 id → 점수) — 그 계약을 이어 잴 때만 뺀다 */
  into?: Record<string, number>;
  /** 이 계약의 값보다 먼저 세어 준 만큼 — 제안과 제작이 계약보다 커서 그 값으로 센 달이 있을 때. 그 계약을 이어 잴 때 뺀다 */
  ahead?: number;
  /** 0배나 겹침으로 뺀 달이 있으면, 그 전까지 센 값. 다른 성과의 바닥에는 이것이 깔린다 */
  base?: { type: PerfType; full: number; stage: number };
}
export interface LogRow {
  seq: number;
  at: number;
  actor: string;
  /** 누구인가 — 임원의 문서 id, AI 면 ai:judge · ai:audit. 이름은 나중에 바뀔 수 있어 이것으로 찾는다 */
  by?: string;
  kind: string;
  month: string;
  itemId?: string;
  text: string;
  data?: Record<string, unknown>;
  prev: string;
  hash: string;
}

// ---- 도우미 ----------------------------------------------------
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(v);
export const isYmd = (v: unknown): v is string => typeof v === "string" && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
export const prevMonth = (m: string) => {
  const [y, n] = m.split("-").map(Number);
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, "0")}`;
};
export const nextMonth = (m: string) => {
  const [y, n] = m.split("-").map(Number);
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`;
};
/** 다음 날 */
export const nextDay = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const shortId = () => Math.random().toString(36).slice(2, 10);
export const itemNo = (i: Pick<PerfItem, "no">) => `성과 ${i.no}`;

/** 묶음 이름의 열쇠 — 띄어쓰기 · 기호만 다른 같은 이름을 한 열쇠로 */
export const rootKey = (label: string) => label.toLowerCase().replace(/\(주\)|주식회사|㈜/g, "").replace(/[^0-9a-z가-힣]/g, "").slice(0, 60);

/** 두 글이 얼마나 같은가 (0~1) — 두 글자씩 잘라 겹치는 몫. 같은 성과를 또 올린 것 · 뺐다가 다시 올린 것을 알아본다 */
export function alike(a: string, b: string): number {
  const cut = (s: string) => {
    const t = s.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
    const n = new Map<string, number>();
    for (let i = 0; i < t.length - 1; i++) n.set(t.slice(i, i + 2), (n.get(t.slice(i, i + 2)) ?? 0) + 1);
    return n;
  };
  const x = cut(a);
  const y = cut(b);
  const size = (m: Map<string, number>) => [...m.values()].reduce((k, v) => k + v, 0);
  const all = size(x) + size(y);
  return all ? (2 * [...x].reduce((k, [g, v]) => k + Math.min(v, y.get(g) ?? 0), 0)) / all : 0;
}
type Told = Pick<PerfItem, "title" | "summary">;
export const sameStory = (a: Told, b: Told) => alike(`${a.title} ${a.summary}`, `${b.title} ${b.summary}`);

/**
 * 이 달에 다시 심사할 수 있는 때 (0 이면 지금). 처음 여섯 번은 바로, 그 뒤로는 하루에 한 번이다.
 * 막아 버리지 않으므로 뒤늦게 덧붙인 일도, 다른 사람의 이의도 확정 전에는 반드시 심사를 받는다.
 */
export function nextTurn(s: Pick<MonthState, "turns" | "judgeCount" | "judgedAt"> | undefined, why: "own" | "rest"): number {
  const used = s ? (s.turns?.[why] ?? (why === "own" ? s.judgeCount : 0)) : 0;
  return used < REJUDGE_LIMIT ? 0 : s!.judgedAt + REJUDGE_REST_MS;
}

/** 누가 했는지 아직 모른다고 적은 것 — 밝혀질 때까지 그 몫을 아무에게도 주지 않는다 */
export const isUnknown = (v?: string) => !!v && /확인\s*중/.test(v);
/** 참여한 사람이 모두 확인했는가 — 그때부터 네 사람 사이의 비율은 합의한 대로 간다 */
export const allConfirmed = (i: Pick<PerfItem, "people" | "confirms">) => i.people.every((p) => !!i.confirms[p.id]);
export const isGrade = (v: unknown): v is Grade => typeof v === "string" && (GRADES as readonly string[]).includes(v);
