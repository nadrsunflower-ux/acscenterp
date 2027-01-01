// ============================================================
//  성과 관리 — 내가 확인할 것 · 답할 것 · 아직 보지 않은 것 (순수 함수)
// ------------------------------------------------------------
//  정산 화면의 할 일, 성과 목록의 거르기, 상세의 단추가 같은 규칙으로 세게 한곳에 둔다.
//  여기에 들어오는 성과는 모두 보고 있는 달의 모습이다 (content.ts 의 itemAt).
// ============================================================
import { bodyPrint, contentMonth } from "./content";
import { verdictAt } from "./engine";
import type { Exec, PerfItem } from "./model";

export const isIn = (i: Pick<PerfItem, "people">, id: string) => i.people.some((p) => p.id === id);
/** 고칠 수 있는 성과인가 — 함께 한 사람과 등록한 사람. 아니면 덧붙이거나 「나도 함께 했습니다」 로 먼저 들어온다 */
export const isMine = (i: Pick<PerfItem, "people" | "createdBy">, id: string) => isIn(i, id) || i.createdBy === id;
/** 이 달에 적은 내용인가 — 앞 달에 적은 것은 앞 달 화면에서 확인한다 */
export const isHere = (i: PerfItem, month: string) => !i.void && contentMonth(i) === month;

/** 내 이름이 있는데 아직 확인하지 않은 것 */
export const toConfirm = (i: PerfItem, me: string, month: string) => isHere(i, month) && isIn(i, me) && !i.confirms[me];

/** 물음을 받은 사람 — 함께 한 사람과, 물음에 이름이 나온 사람 */
export const askedOf = (i: PerfItem, execs: Exec[]): string[] => (i.ask && !i.void ? execs.filter((e) => isIn(i, e.id) || i.ask!.includes(e.name)).map((e) => e.id) : []);
/** 물음을 받고 아직 답하지 않은 사람 */
export const askLeft = (i: PerfItem, execs: Exec[]) => askedOf(i, execs).filter((id) => !i.answered?.[id]);

/** 지금 적힌 내용과 근거를 보았나 — 본 뒤에 고쳤으면 다시 봐야 한다 */
export const hasSeen = (i: PerfItem, id: string) => i.seen?.[id]?.print === bodyPrint(i);
/** 다른 사람 혼자 적혀 있는데 내가 아직 보지 않은 것 */
export const toSee = (i: PerfItem, me: string, month: string) => isHere(i, month) && i.people.length === 1 && !isIn(i, me) && !hasSeen(i, me);

/** 앞 달에 맺은 내 계약 가운데 할 일이 남았는데 이 달에 한 일을 아직 적지 않은 것 — 입금은 장부가 알려 주지만 한 일은 적어야 센다. done 은 장부에서 끝난 계약 */
export function isGoing(i: PerfItem, me: string, month: string, done = false): boolean {
  const at = i.months[month];
  if (i.void || done || !isIn(i, me) || contentMonth(i) >= month || (at && !at.from)) return false;
  const v = verdictAt(i, month);
  return v?.type === "sales" && (!!v.monthly || (v.deliver ?? 0) < 100);
}

/** 올린 사람이 내 이름을 뺐고, 내가 아직 맞다 · 아니다를 말하지 않은 것 */
export const wasDropped = (i: PerfItem, me: string, month: string) => isHere(i, month) && !!i.dropped?.[me] && !isIn(i, me);
