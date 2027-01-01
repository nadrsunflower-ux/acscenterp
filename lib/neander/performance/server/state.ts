import "server-only";

// ============================================================
//  이 달의 상태 — 저장된 판단에 지금 장부를 넣고, 다시 심사할 것을 가린다 (순수 함수)
// ------------------------------------------------------------
//  여기에 들어오는 성과는 모두 그 달에 본 것이다 (content.ts 의 itemAt).
//
//  장부가 움직인 것은 아무도 말하지 않아도 여기서 알아챈다.
//    · 지난달 계약에 이 달 입금이 더 들어왔거나 일이 끝났다   지난 판단에 새 장부를 넣어 계산한다 (AI 를 다시 부르지 않는다).
//      계약 금액이 늘었을 때도 같다. 그 달에 새로 이은 도움이 있으면 그 세기만 심사한다
//    · 협의하던 일이 계약이 됐다                         유형부터 달라지므로 다시 심사한다
//    · 매달 받는 요금이 이 달에도 들어왔다                 이 달에 한 일을 새로 심사한다
// ============================================================
import { wroteIn } from "../content";
import { fullOf, stageRatio, verdictOf } from "../engine";
import { nextTurn, type CarriedItem, type MonthDoc, type MonthState, type PerfItem, type PerfLink } from "../model";
import { RETRY_LIMIT, RULE_VERSION } from "../rules";
import { bondsOf, inputHash, sidesOf, type BriefArgs } from "./brief";
import { factsOf, monthlyOf, standingOf, type ProjectFact } from "./facts";

type Projects = Map<string, ProjectFact>;
type Carry = Record<string, CarriedItem>;
const projectOf = (i: PerfItem, projects: Projects) => (i.money?.projectId ? projects.get(i.money.projectId) : undefined);
/** 이 달보다 앞에서 마지막으로 심사한 달 */
const lastBefore = (i: PerfItem, month: string) => Object.keys(i.months).filter((m) => m < month).sort().pop();

/** 앞 달의 판단을 이어 쓴 달(from)이면 그 판단을 한 달의 것 */
const rootOf = (i: PerfItem, at: string): MonthState => {
  const { from } = i.months[at];
  return from && i.months[from] ? rootOf(i, from) : i.months[at];
};
/** 이어 쓴 달의 판단 — 앞 달을 다시 심사했으면 그 새 판단으로 센다. 이 달 것은 이 달에 새로 물은 도움의 세기뿐이다 */
function heldOf(i: PerfItem, at: string): MonthState {
  const s = i.months[at];
  if (!s.from || !i.months[s.from]) return s;
  return { ...s, opinions: heldOf(i, s.from).opinions.map((o) => ({ ...o, links: { ...s.opinions.find((x) => x.judge === o.judge)?.links, ...o.links } })) };
}

/** 지난달까지 심사한 계약에 이 달 들어 입금이 더 찍혔거나, 일이 끝났거나, 계약 금액이 늘었으면 마지막으로 심사한 달 */
function ledgerSince(i: PerfItem, month: string, projects: Projects, carry: Carry): string | undefined {
  const at = lastBefore(i, month);
  const p = projectOf(i, projects);
  if (!at || !p) return undefined;
  const { verdict: v, opinions } = rootOf(i, at);
  const now = standingOf(i, month, p);
  if (v.type !== "sales" || now.signed === false) return undefined;
  if (v.monthly) return monthlyOf(i, p)?.tail ? at : undefined;
  if (stageRatio("sales", "won", now.done ? 100 : v.deliver, p.paidPct) > (carry[i.id]?.stage ?? v.held ?? v.stage) + 1e-9) return at;
  // 단계가 그대로여도 금액이 늘었거나, 금액이 늘어난 뒤에 남은 입금 · 완료가 찍힌 것일 수 있다 (늘기 전에 이미 100%까지 갔던 계약).
  // 원가만 달라진 것은 새로 한 일이 아니라 지난달 것을 고쳐 셈하는 일이라 보지 않는다
  const grew = !!v.keepPct && p.supply > (v.netWon! * 100) / v.keepPct + 1;
  const more = p.paidPct > (carry[i.id]?.paid ?? v.paid ?? 0) || (!!now.done && (v.deliver ?? 0) < 100);
  return (grew || more) && fullOf(verdictOf(i, opinions, factsOf(i, projects, carry, month), [])) > (carry[i.id]?.money ?? fullOf(v)) + 1e-9 ? at : undefined;
}
/** 앞선 판단 어디에도 세기가 적혀 있지 않은 도움 — 장부만 움직인 달에 새로 이은 것이다 */
export const newHelps = (helpers: BriefArgs["helpers"], s: Pick<MonthState, "opinions">) => helpers.filter((h) => !s.opinions.some((o) => h.link.id in o.links));

/** 저장된 판단에 지금 장부를 넣어 다시 합친다 */
export function refresh(items: PerfItem[], links: PerfLink[], month: string, projects: Projects, carry: Carry): PerfItem[] {
  return items.map((i) => {
    if (i.void) return i;
    const from = i.months[month] ? undefined : ledgerSince(i, month, projects, carry);
    const s = i.months[month] ? heldOf(i, month) : from ? { ...heldOf(i, from), from } : undefined;
    if (!s) return i;
    const ids = links.filter((l) => l.to === i.id).map((l) => l.id);
    return { ...i, months: { ...i.months, [month]: { ...s, verdict: verdictOf(i, s.opinions, factsOf(i, projects, carry, month), ids) } } };
  });
}

/** 장부가 움직여 지난 판단으로는 이 달을 잴 수 없게 됐나 */
export function ledgerMoved(i: PerfItem, month: string, p?: ProjectFact): boolean {
  const at = i.months[month] ? month : lastBefore(i, month);
  if (!p || !at) return false;
  const s = i.months[at];
  if (standingOf(i, month, p).signed && !s.signed && (s.signed === false || s.verdict.type !== "sales")) return true;
  const fee = monthlyOf(i, p);
  return at !== month && !!s.verdict.monthly && !!fee && !fee.tail && fee.paidPct > 0;
}

/** 심사한 뒤 무엇이 달라졌나 — 올린 쪽이 고친 것(own)과 남의 이의 · 이어진 일 · 장부(rest) — 그리고 언제부터 다시 심사할 수 있나 */
export interface Turn {
  own: boolean;
  rest: boolean;
  /** 0 이면 지금 */
  until: number;
}
export function turnOf(i: PerfItem, month: string, bonds: Pick<BriefArgs, "helpers" | "serves">, moved: boolean, s: MonthState | undefined = i.months[month]): Turn | null {
  if (!s || s.from) return { own: true, rest: false, until: 0 };
  const now = sidesOf(i, month, bonds);
  const old = s.rule !== RULE_VERSION;
  const same = s.input === inputHash(i, month, bonds);
  const rest = moved || (!same && s.rest !== undefined && s.rest !== now.rest);
  const own = !same && (s.own !== undefined ? s.own !== now.own : !rest);
  if (!own && !rest && same && !old) return null;
  return { own, rest, until: old ? 0 : Math.min(own || !rest ? nextTurn(s, "own") : Infinity, rest ? nextTurn(s, "rest") : Infinity) };
}

export interface Pending {
  /** 다시 심사해야 한다 — 아직 심사하지 않았거나, 심사한 뒤 내용이나 장부가 바뀌었다 */
  dirty?: true;
  /** 그 까닭이 장부다 (계약이 됐거나 이 달 요금이 들어왔다) */
  moved?: true;
  /** 바로 심사하는 횟수를 다 써서, 이때부터 다시 심사할 수 있다 */
  until?: number;
  /** 내용은 그대로인데 답하지 못한 심사가 남아 있다 — 그 심사만 다시 부르면 된다 */
  lack?: true;
}
/** 답하지 못한 심사를 아직 더 불러 볼 수 있나 */
export const lacks = (s?: MonthState) => !!s?.missing?.length && (s.asks ?? 0) < RETRY_LIMIT;
export function pendingOf(i: PerfItem, month: string, c: { items: PerfItem[]; links: PerfLink[]; projects: Projects }, now = Date.now()): Pending {
  if (i.void) return {};
  const s = i.months[month];
  const moved = ledgerMoved(i, month, projectOf(i, c.projects));
  const bonds = bondsOf(i.id, c.items, c.links);
  // 이 달에 심사한 적이 없으면 (지난 판단을 이어 쓴 것도) 이 달에 적은 것이 있거나, 이의가 달렸거나, 부르다 끊긴 심사가 있는지 본다.
  // 지난 판단을 이어 쓴 것에 새로 이은 도움이 있으면, 묻지 않은 채 0으로 두지 않게 그것도 심사할 것이다
  if (!s || s.from) return moved || touchedIn(i, month) || i.job?.step === "failed" || (!!s && newHelps(bonds.helpers, s).length > 0) ? { dirty: true, ...(moved ? { moved: true } : {}) } : {};
  const turn = turnOf(i, month, bonds, moved);
  if (!turn && lacks(s) && (!i.job || i.job.step === "failed")) return { dirty: true, lack: true };
  return turn ? { dirty: true, ...(moved ? { moved: true } : {}), ...(turn.until > now ? { until: turn.until } : {}) } : {};
}
/** 이 달에 적은 내용 · 기록 · 이의가 있나 */
export const touchedIn = (i: PerfItem, month: string) => wroteIn(i, month) || i.objections.some((x) => x.month === month);

/** 저장한 차례 — 시각으로 견주면, 저장하는 사이에 시작한 감사가 그 심사를 본 것으로 잡힌다 */
const seqOf = (s?: MonthState) => (s ? s.seq ?? 1 : 0);
/** 지난 감사가 자료를 읽은 뒤에 저장된 심사 — 이번 감사가 새로 볼 것 */
export const freshSince = (items: PerfItem[], month: string, auditSeq = 0) => new Set(items.filter((i) => !i.void && seqOf(i.months[month]) > auditSeq).map((i) => i.id));
/** 감사가 보지 않은 심사가 있나 — 있으면 감사가 끝나기 전에는 확정하지 않는다 */
export const auditDue = (items: PerfItem[], doc: Pick<MonthDoc, "status" | "auditSeq">, month: string) => doc.status === "open" && freshSince(items, month, doc.auditSeq).size > 0;
