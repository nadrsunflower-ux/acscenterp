"use client";

// ============================================================
//  성과 목록 — 사업 · 사람 · 상태로 걸러 보고, 줄을 누르면 상세
// ============================================================
import { useMemo, useState, type KeyboardEvent } from "react";
import { Flag as FlagIcon, MessageSquareWarning, Plus } from "lucide-react";
import { Button, Card, EmptyState, Icon, SearchInput, SegmentedControl, Select, cn, useStickyState } from "@/components/neander/ui";
import { otherOf } from "@/lib/neander/performance/engine";
import { allConfirmed, itemNo } from "@/lib/neander/performance/model";
import { BIZ, BIZ_LABEL, TYPE_RULE, stageText, type Biz } from "@/lib/neander/performance/rules";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { askLeft, isGoing, isHere, isIn, toConfirm, toSee } from "@/lib/neander/performance/todo";
import { inMonth, isActive, isShort, restsUntil, usePerf, writtenIn } from "./ctx";
import { BizName, Dot, JobState, ShareBar, monthName, num, pct, periodText, shareParts } from "./parts";

export type StateFilter = "all" | "mine" | "ask" | "unseen" | "open" | "wait" | "flag" | "object" | "going" | "past" | "void";
const STATES: { value: StateFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "mine", label: "내가 확인할 것" },
  { value: "ask", label: "내가 답할 물음" },
  { value: "unseen", label: "내가 안 본 것" },
  { value: "open", label: "확인이 덜 된 것" },
  { value: "wait", label: "심사 전 · 심사 중" },
  { value: "flag", label: "감사가 지적한 것" },
  { value: "object", label: "이의가 있는 것" },
  { value: "going", label: "이어지는 내 계약" },
  { value: "past", label: "앞 달에 올린 성과" },
  { value: "void", label: "뺀 성과" },
];
type Sort = "points" | "recent" | "no";
interface View { biz: Biz | "all"; who: string; sort: Sort }
/** 앞 달에 올린 것 가운데 이 달 일이 아직 적히지 않은 것 — 여기서 열어 덧붙인다 */
const isPast = (i: ItemView, month: string) => !i.void && writtenIn(i) < month && (!i.months[month] || !!i.months[month].from);
const okView = (v: unknown) => !!v && typeof v === "object" && "biz" in v && "who" in v && "sort" in v;
/** 사업 · 사람 · 차례는 이 브라우저가 기억한다. 할 일을 눌러 들어올 때 풀 수 있게 페이지가 쥔다 */
export const useItemsView = () => useStickyState<View>("performance.items", { biz: "all", who: "all", sort: "points" }, okView);

export function ItemsTab({ state, setState, view, setView }: { state: StateFilter; setState: (s: StateFilter) => void; view: View; setView: (v: View) => void }) {
  const { data, me, openItem, openAdd, closed } = usePerf();
  const [q, setQ] = useState("");
  const s = data.settlement;
  const flagged = useMemo(() => new Set(data.doc.flags.flatMap((f) => f.itemIds)), [data.doc.flags]);
  const rows = useMemo(() => {
    const word = q.trim().toLowerCase();
    const bizOf = (i: ItemView) => s.items[i.id]?.biz ?? i.biz;
    const goes = (i: ItemView) => isGoing(i, me.id, data.month, data.projects[i.money?.projectId ?? ""]?.done);
    const keep = (i: ItemView) => {
      if (state === "void" ? !i.void || i.month !== data.month : state === "past" ? !isPast(i, data.month) : state === "going" ? !goes(i) : !inMonth(i, data.month)) return false;
      if (view.biz !== "all" && bizOf(i) !== view.biz) return false;
      if (view.who !== "all" && !isIn(i, view.who)) return false;
      // 앞 달에 적은 내용의 확인은 앞 달 화면에서 받는다
      const here = isHere(i, data.month);
      if (state === "mine" && !toConfirm(i, me.id, data.month)) return false;
      if (state === "ask" && !(here && askLeft(i, data.execs).includes(me.id))) return false;
      if (state === "unseen" && !toSee(i, me.id, data.month)) return false;
      if (state === "open" && (!here || allConfirmed(i))) return false;
      if (state === "wait" && !i.dirty && !isActive(i.job)) return false;
      if (state === "flag" && !flagged.has(i.id)) return false;
      if (state === "object" && !i.objections.some((o) => o.month === data.month)) return false;
      return !word || `${i.title} ${i.rootLabel} ${i.summary} ${i.people.map((p) => p.did).join(" ")} ${itemNo(i)}`.toLowerCase().includes(word);
    };
    const at = (i: ItemView) => s.items[i.id]?.points ?? -1;
    return data.items.filter(keep).sort((a, b) => (view.sort === "points" ? at(b) - at(a) : view.sort === "recent" ? b.updatedAt - a.updatedAt : 0) || a.no - b.no);
  }, [data, s, view, state, q, me.id, flagged]);
  const past = data.items.some((i) => isPast(i, data.month));
  const none = !data.items.some((i) => inMonth(i, data.month));
  const top = Math.max(0.01, ...rows.map((i) => s.items[i.id]?.points ?? 0));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2.5">
        <div className="nd-scroll max-w-full overflow-x-auto">
          <SegmentedControl<Biz | "all"> ariaLabel="사업" value={view.biz} onChange={(biz) => setView({ ...view, biz })} options={[{ value: "all", label: "모든 사업" }, ...BIZ.map((b) => ({ value: b, label: BIZ_LABEL[b] }))]} />
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 sm:min-w-[610px]">
        <Select className="w-[7.5rem]" aria-label="함께 한 사람" value={view.who} onChange={(e) => setView({ ...view, who: e.target.value })}>
          <option value="all">모든 사람</option>
          {data.execs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
        <Select className="w-[9.25rem]" aria-label="상태" value={state} onChange={(e) => setState(e.target.value as StateFilter)}>
          {STATES.filter((x) => (x.value !== "past" && x.value !== "going") || past || state === x.value).map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </Select>
        <SearchInput size="md" className="w-[11rem] max-w-[22rem] grow max-sm:w-full max-sm:max-w-none" value={q} onValueChange={setQ} placeholder="제목 · 고객 · 한 일" />
        <Select className="ml-auto w-[8.5rem] max-sm:ml-0" aria-label="차례" value={view.sort} onChange={(e) => setView({ ...view, sort: e.target.value as Sort })}>
          <option value="points">점수 높은 순</option>
          <option value="recent">최근 바뀐 순</option>
          <option value="no">올린 순</option>
        </Select>
        </div>
      </div>

      {!rows.length ? (
        <EmptyState title={none ? `${monthName(data.month)}에 올린 성과가 없습니다` : "여기에 맞는 성과가 없습니다"} description={closed ? undefined : none ? "한 일을 말하듯 적으면 칸을 채워 드립니다." : "거르는 조건을 바꾸거나 새 성과를 올려 주세요."} action={closed ? undefined : <Button icon={Plus} onClick={() => openAdd()}>성과 추가</Button>} />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1fr)_150px_170px_130px] gap-5 border-b border-nd-line bg-nd-sunken px-5 py-2.5 text-[13px] font-medium text-nd-fg-3 lg:grid">
            <span>성과 {rows.length}건</span><span>사업 · 유형</span><span>누구의 몫</span><span className="text-right">{monthName(data.month)} 점수</span>
          </div>
          <ul className="divide-y divide-nd-line">
            {rows.map((i) => <ItemRow key={i.id} item={i} top={top} flagged={flagged.has(i.id)} onOpen={() => openItem(i.id, rows.map((r) => r.id))} />)}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ItemRow({ item: i, top, flagged, onOpen }: { item: ItemView; top: number; flagged: boolean; onOpen: () => void }) {
  const { data, execOf, me, closed } = usePerf();
  const score = data.settlement.items[i.id];
  const v = i.months[data.month]?.verdict;
  const biz = score?.biz ?? i.biz;
  const shares = score?.shares ?? Object.fromEntries(i.people.map((p) => [p.id, p.claim / 100]));
  const other = (v ? otherOf(i, v) : i.other) / 100;
  const left = writtenIn(i) === data.month ? i.people.filter((p) => !i.confirms[p.id]).length : 0;
  const objections = i.objections.filter((o) => o.month === data.month).length;
  const key = (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onOpen();
    }
  };
  return (
    <li>
      <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={key} aria-label={`${i.title} 열기`} className={cn("grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-4 py-3 transition-colors duration-nd-fast hover:bg-nd-sunken sm:px-5 lg:grid-cols-[minmax(0,1fr)_150px_170px_130px] lg:items-center lg:gap-x-5 lg:py-3.5", i.void && "opacity-60")}>
        <div className="min-w-0">
          <p className="text-[15px] font-medium leading-snug text-nd-fg">{i.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-nd-fg-3">
            <BizName biz={biz} className="text-nd-fg-2 lg:hidden" size={13} />
            <span>{itemNo(i)}</span>
            {i.month < data.month && <span>{monthName(i.month)}부터 이어 온 성과</span>}
            {periodText(i) && <span>{periodText(i)}</span>}
            {v && <span>{stageText(v)}</span>}
            {i.void && <span className="text-nd-danger-text">뺀 성과 — {i.void.reason}</span>}
            {!i.void && left > 0 && <span>확인 {i.people.length - left}/{i.people.length}</span>}
            {!closed && isHere(i, data.month) && askLeft(i, data.execs).includes(me.id) && <span className="text-nd-info-text">답할 물음 있음</span>}
            {flagged && <span className="inline-flex items-center gap-1 text-nd-warning-text"><Icon icon={FlagIcon} size={13} />감사 지적</span>}
            {objections > 0 && <span className="inline-flex items-center gap-1 text-nd-info-text"><Icon icon={MessageSquareWarning} size={13} />이의 {objections}</span>}
          </p>
        </div>
        <div className="hidden text-[13px] lg:block">
          <BizName biz={biz} className="text-nd-fg" size={14} />
          <span className="mt-0.5 block text-nd-fg-3">{TYPE_RULE[score?.type ?? i.type].label}</span>
        </div>
        <div className="max-lg:order-last max-lg:col-span-2 max-lg:flex max-lg:items-center max-lg:gap-3">
          <ShareBar parts={shareParts(shares, data.execs, other)} className="max-lg:w-20 max-lg:shrink-0" />
          <p className="flex min-w-0 flex-wrap gap-x-2.5 text-[13px] text-nd-fg-2 lg:mt-1.5">
            {i.people.map((p) => {
              const e = execOf(p.id);
              return e && <span key={p.id} className="inline-flex items-center gap-1"><Dot color={e.color} size={7} />{e.name.slice(1)} {pct(shares[p.id] ?? 0, 0)}</span>;
            })}
          </p>
        </div>
        <div className="text-right max-lg:max-w-[9rem]">
          {score && !i.void ? (
            <>
              <span className="nd-num text-[17px] font-semibold text-nd-fg">{num(score.points)}</span>
              <span className="mt-1 hidden h-1 rounded-full bg-nd-fg/[.07] lg:block"><span className="block h-full rounded-full bg-nd-fg-2 transition-[width] duration-500 ease-nd" style={{ width: `${Math.max(1, (score.points / top) * 100)}%` }} /></span>
              {(isActive(i.job) || isShort(i.job) || i.dirty || !!restsUntil(i)) && <span className="mt-1.5 block"><JobState item={i} compact /></span>}
            </>
          ) : !i.void && (i.dirty || i.job || writtenIn(i) === data.month ? <JobState item={i} compact /> : <span className="text-[13px] text-nd-fg-3">{monthName(data.month)} 기록 없음</span>)}
        </div>
      </div>
    </li>
  );
}
