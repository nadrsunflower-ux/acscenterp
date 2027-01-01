"use client";

// ============================================================
//  정산 — 누가 얼마를 받는가, 그 돈이 어디서 왔는가
// ------------------------------------------------------------
//  금액은 저장된 숫자가 아니라 지금 판단 · 장부로 방금 계산한 값이다. 입금이 장부에 찍히거나
//  성과가 올라오면 이 화면의 숫자가 그대로 움직인다.
// ============================================================
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge, Card, EmptyState, Icon, SectionHeader, SegmentedControl, cn } from "@/components/neander/ui";
import { bizFlow, itemFlow, type FlowData, type FlowNode } from "@/lib/neander/performance/flow";
import { wonOf, type BizResult } from "@/lib/neander/performance/engine";
import { BIZ, BIZ_HINT, BIZ_LABEL, BIZ_SHORT, FULL_POINTS, POOL_WON, type Biz } from "@/lib/neander/performance/rules";
import { toConfirm } from "@/lib/neander/performance/todo";
import { inMonth, usePerf } from "./ctx";
import { FlowChart, useWidth } from "./FlowChart";
import { BizName, DeltaText, Dot, ShareBar, monthName, pct, pts, shareParts, useDelta, useTween, won } from "./parts";
import type { StateFilter } from "./ItemsTab";
import { PersonMoney } from "./PersonMoney";
import { ConsentCard, FeedCard, TodoCard } from "./SettleSide";

/** 이보다 좁으면 띠 그림과 표 대신, 사업마다 막대와 비율을 한 목록으로 보인다 */
const WIDE = 630;
/** 금액의 글자 크기 — 일곱 자리 금액이 한 칸에 들어가는 만큼 (쉼표까지 글자 크기의 4.75배, 앞 여백과 「원」 이 32) */
const sizeOf = (width: number, cols: number) => Math.min(29, ((width - 48 - 20 * (cols - 1)) / cols - 32) / 4.75);

/** 걸린 돈을 다 나누지 않은 까닭 */
const lessText = (r: BizResult) => `점수가 ${FULL_POINTS}점보다 적어 ${won(r.open)}만 나눕니다`;
const isLess = (r: BizResult) => r.total > 0 && r.open < r.pool;
/** 사업마다 모인 점수가 달라 같은 점수도 받는 돈이 다르다 — 그 까닭을 숫자로 보인다 */
const eachText = (r: BizResult) => `1점에 ${won(Math.round(wonOf(r, 1) / 100) * 100)}`;
function restText(rows: BizResult[]): string {
  const none = rows.some((r) => !r.total);
  const less = rows.some(isLess);
  return none && less ? `성과가 없거나 점수가 ${FULL_POINTS}점보다 적은 사업의` : less ? `점수가 ${FULL_POINTS}점보다 적은 사업의` : "성과가 없는 사업의";
}

export function SettleTab({ goItems, goRecord }: { goItems: (state: StateFilter) => void; goRecord: () => void }) {
  const { data, closed } = usePerf();
  const s = data.settlement;
  const paid = data.execs.reduce((n, e) => n + (s.people[e.id]?.won ?? 0), 0);
  const all = BIZ.reduce((n, b) => n + (data.doc.pools[b] ?? POOL_WON), 0);
  const judged = Object.keys(s.items).length;
  const agreed = data.execs.filter((e) => data.doc.consents[e.id]?.digest === data.digest).length;
  const [col, width] = useWidth<HTMLDivElement>();
  const wide = width >= WIDE;
  const cols = !width || sizeOf(width, 4) >= 20.5 ? 4 : 2;
  const [who, setWho] = useState<string | null>(null);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px] min-[1400px]:grid-cols-[minmax(0,1fr)_340px]">
      <div ref={col} className="flex min-w-0 flex-col gap-4">
        <Card padding="none" className="overflow-hidden">
          <div className="px-5 pb-5 pt-5 sm:px-6">
            <h2 className="text-[19px] font-semibold leading-snug text-nd-fg">
              {monthName(data.month)} 보너스 {Math.round(all / 10_000).toLocaleString("ko-KR")}만 원{closed ? (paid < all ? ` 가운데 ${won(paid)}을 나눴습니다` : "을 이렇게 나눴습니다") : judged ? ", 지금은 이렇게 나뉩니다" : ""}
              {data.doc.trial && <Badge size="lg" tone="warning" className="ml-2.5 align-middle">연습 달 · 지급하지 않음</Badge>}
            </h2>
            <p className="mt-1 text-[14px] text-nd-fg-2">
              {closed ? "네 사람이 모두 동의해 확정한 금액입니다." : judged ? `심사를 마친 성과 ${judged}건으로 계산한 예상 금액입니다. 지금 동의한 사람은 ${agreed}명입니다.` : "아직 심사를 마친 성과가 없습니다. 한 일을 올리고 심사가 끝나면 점수와 금액이 나옵니다."}
              {judged > 0 && paid < all && ` ${restText(BIZ.map((b) => s.biz[b]))} ${won(all - paid)}은 나누지 않았습니다.`}
            </p>
            <div className={cn("mt-5 grid gap-5", cols === 4 ? "grid-cols-4" : "grid-cols-2")}>
              {data.execs.map((e) => <Amount key={e.id} id={e.id} total={paid} size={width ? Math.max(18, sizeOf(width, cols)) : 24} onOpen={() => setWho(e.id)} />)}
            </div>
          </div>
          <FlowSection wide={wide} />
        </Card>
        {wide && <ShareTable />}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <TodoCard goItems={goItems} />
        <ConsentCard goItems={goItems} />
        <FeedCard goRecord={goRecord} />
      </div>
      {who && <PersonMoney id={who} onClose={() => setWho(null)} />}
    </div>
  );
}

/** 한 사람의 금액 — 누르면 어느 성과에서 왔는지 뜬다 */
function Amount({ id, total, size, onOpen }: { id: string; total: number; size: number; onOpen: () => void }) {
  const { data, execOf, me, closed } = usePerf();
  const e = execOf(id)!;
  const value = data.settlement.people[id]?.won ?? 0;
  const shown = useTween(value);
  const delta = useDelta(value, data.month);
  const left = closed ? 0 : data.items.filter((i) => toConfirm(i, id, data.month)).length;
  return (
    <button type="button" onClick={onOpen} aria-label={`${e.name} ${won(value)}, 어느 성과에서 왔는지 보기`} className="group -my-1 flex min-w-0 flex-col items-start justify-start rounded-r-nd-sm border-l-[3px] py-1 pl-3 text-left hover:bg-nd-fg/[.03]" style={{ borderColor: e.color }}>
      <div className="flex items-center gap-1.5 text-[14px] text-nd-fg-2"><span className="group-hover:underline">{e.name}</span>{id === me.id && <span className="text-[13px] text-nd-fg-3">(나)</span>}<Icon icon={ChevronRight} size={14} className="text-nd-fg-4" /></div>
      <div className="mt-0.5 whitespace-nowrap font-bold leading-tight tracking-[-0.02em] text-nd-fg" style={{ fontSize: size }}>
        {Math.round(shown).toLocaleString("ko-KR")}<span className="ml-0.5 text-[15px] font-medium text-nd-fg-2">원</span>
      </div>
      <div className="mt-0.5 flex min-h-[20px] flex-wrap items-baseline gap-x-2 text-[13px] text-nd-fg-3">
        <span>전체의 {total > 0 ? pct(value / total) : "0%"}</span>
        {left > 0 && <span>확인 전 {left}건</span>}
        <DeltaText value={delta} />
      </div>
    </button>
  );
}

type View = "all" | Biz;
function FlowSection({ wide }: { wide: boolean }) {
  const { data, openItem } = usePerf();
  const [view, setView] = useState<View>("all");
  const [ref, width] = useWidth<HTMLDivElement>();
  const s = data.settlement;
  const flow = useMemo<FlowData>(() => (view === "all" ? bizFlow(s, data.execs) : itemFlow(s, data.items, view, data.execs)), [view, s, data.execs, data.items]);
  const none = !Object.keys(s.items).length;
  if (none) return null;
  const pick = (n: FlowNode) => (n.item ? openItem(n.item) : n.biz && setView(n.biz));
  const empty = view !== "all" && !flow.left.length;
  return (
    <div className="border-t border-nd-line px-5 pb-6 pt-4 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-nd-fg-2">
          {view === "all" ? "사업마다 50만 원이 누구에게 갔는지입니다. 사업을 누르면 어떤 성과에서 왔는지 보입니다." : `${BIZ_LABEL[view]}에서 나눈 ${won(s.biz[view].open)}이 어떤 성과를 거쳐 누구에게 갔는지입니다. 성과를 누르면 심사 내용이 열립니다.`}
        </p>
        <div className="nd-scroll max-w-full overflow-x-auto">
          <SegmentedControl<View> ariaLabel="어디서 온 돈인지" value={view} onChange={setView} options={[{ value: "all", label: "전체" }, ...BIZ.map((b) => ({ value: b, label: BIZ_SHORT[b] }))]} />
        </div>
      </div>
      <div ref={ref}>
        {empty ? (
          <EmptyState compact title={`${BIZ_LABEL[view as Biz]}에는 아직 심사한 성과가 없습니다`} description={BIZ_HINT[view as Biz]} />
        ) : wide ? (
          <FlowChart key={view} data={flow} width={width} onPick={pick} label={view === "all" ? "사업에서 사람으로 나뉜 금액" : `${BIZ_LABEL[view]}의 성과에서 사람으로 나뉜 금액`} />
        ) : (
          <FlowList data={flow} onPick={pick} />
        )}
      </div>
    </div>
  );
}

/** 그 사업으로 센 이 달 성과 수 */
function useCount() {
  const { data } = usePerf();
  const items = data.items.filter((i) => inMonth(i, data.month));
  return (b: Biz) => items.filter((i) => (data.settlement.items[i.id]?.biz ?? i.biz) === b).length;
}

/** 좁은 화면 — 같은 자료를 막대 목록으로. 사업마다 볼 때는 사람별 비율까지 여기서 읽는다 */
function FlowList({ data, onPick }: { data: FlowData; onPick: (n: FlowNode) => void }) {
  const { data: all } = usePerf();
  const count = useCount();
  const byBiz = data.left.some((n) => n.biz);
  return (
    <ul className={cn("flex flex-col", byBiz ? "gap-3" : "gap-1")}>
      {data.left.map((n) => (
        <li key={n.id}>
          <button type="button" disabled={!(n.item || n.biz)} onClick={() => onPick(n)} className="block w-full rounded-nd-sm py-2 text-left">
            <span className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px]">
              <span className={cn("min-w-0 text-nd-fg", n.item ? "line-clamp-2" : "text-[15px] font-medium")}><span className={cn(n.biz && "mr-2")}>{n.label}</span>{n.biz && <span className="inline-block whitespace-nowrap text-[13px] font-normal text-nd-fg-3">성과 {count(n.biz)}건{all.settlement.biz[n.biz].total > 0 && ` · ${eachText(all.settlement.biz[n.biz])}`}</span>}</span>
              <span className="nd-num shrink-0 text-nd-fg-2">{won(n.value)}</span>
            </span>
            <ShareBar of={n.biz && all.settlement.biz[n.biz].pool} parts={data.right.map((r) => ({ id: r.id, label: r.label, color: r.color ?? "#475569", value: data.links.find((l) => l.from === n.id && l.to === r.id)?.value ?? 0 }))} />
            {n.biz && (
              <span className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
                {all.execs.map((e) => (
                  <span key={e.id} className="flex items-baseline justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-nd-fg-2"><Dot color={e.color} />{e.name}</span>
                    <span className="nd-num text-nd-fg">{pct(all.settlement.biz[n.biz!].share[e.id] ?? 0)}</span>
                  </span>
                ))}
              </span>
            )}
            {n.biz && isLess(all.settlement.biz[n.biz]) && <span className="mt-1.5 block text-[13px] text-nd-fg-2">{lessText(all.settlement.biz[n.biz])}</span>}
          </button>
        </li>
      ))}
      {!byBiz && (
        <li className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-[13px] text-nd-fg-2">
          {data.right.map((r) => <span key={r.id} className="inline-flex items-center gap-1.5"><Dot color={r.color ?? "#475569"} />{r.label}</span>)}
        </li>
      )}
    </ul>
  );
}

/** 사업 × 사람 — 그림의 숫자를 그대로 읽는 표 */
function ShareTable() {
  const { data } = usePerf();
  const s = data.settlement;
  const count = useCount();
  return (
    <Card>
      <SectionHeader size="lg" title="사업마다 누가 얼마나 기여했나" hint="기여 비율과 그만큼의 금액" />
      <div>
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="text-[13px] text-nd-fg-3 [&>th]:pb-2 [&>th]:font-medium">
              <th className="w-[24%]">사업</th>
              {data.execs.map((e) => <th key={e.id} className="text-right"><span className="inline-flex items-center gap-1.5"><Dot color={e.color} />{e.name}</span></th>)}
              <th className="w-[21%] pl-6">나뉜 모양</th>
            </tr>
          </thead>
          <tbody>
            {BIZ.map((b) => {
              const r = s.biz[b];
              return (
                <tr key={b} className="border-t border-nd-line align-middle [&>td]:py-3">
                  <td>
                    <BizName biz={b} className="text-[14px] font-medium text-nd-fg" />
                    <span className="block text-[13px] text-nd-fg-3">성과 {count(b)}건 · {pts(r.total)}</span>
                    {r.total > 0 && <span className="block text-[13px] text-nd-fg-3">{eachText(r)}</span>}
                  </td>
                  {data.execs.map((e) => (
                    <td key={e.id} className="nd-num text-right">
                      <span className={cn("block text-[15px]", r.share[e.id] > 0 ? "font-semibold text-nd-fg" : "text-nd-fg-3")}>{pct(r.share[e.id] ?? 0)}</span>
                      <span className="block text-[13px] text-nd-fg-3">{won(r.won[e.id] ?? 0)}</span>
                    </td>
                  ))}
                  <td className="pl-6">
                    <ShareBar parts={shareParts(r.won, data.execs)} of={r.pool} empty="아직 심사한 성과가 없습니다" />
                    {isLess(r) && <span className="mt-1.5 block text-[13px] leading-snug text-nd-fg-2">{lessText(r)}</span>}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-nd-strong [&>td]:pt-3">
              <td className="text-[14px] font-semibold text-nd-fg">합계</td>
              {data.execs.map((e) => <td key={e.id} className="nd-num text-right text-[15px] font-semibold text-nd-fg">{won(s.people[e.id]?.won ?? 0)}</td>)}
              <td className="pl-6"><ShareBar parts={shareParts(Object.fromEntries(data.execs.map((e) => [e.id, s.people[e.id]?.won ?? 0])), data.execs)} of={BIZ.reduce((n, b) => n + s.biz[b].pool, 0)} /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
