"use client";

// ============================================================
//  이어진 일 — 어떤 일이 어떤 결과로 이어졌는지
// ------------------------------------------------------------
//  결과가 난 사업마다 한 장씩 그린다. 다른 사업에서 온 도움은 옅은 칸으로 선다.
//  사이에 있는 사람을 고르면 그 사람을 거친 일만 모아 본다. 좁은 화면은 목록으로 보인다.
// ============================================================
import { useMemo, useState } from "react";
import { Waypoints } from "lucide-react";
import { Card, EmptyState, Icon, SegmentedControl, cn, useStickyState } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { isTogether, verdictAt } from "@/lib/neander/performance/engine";
import { buildStems } from "@/lib/neander/performance/graph";
import type { PerfLink } from "@/lib/neander/performance/model";
import { BIZ, BIZ_LABEL, LINK_LABEL, LINK_SHARE, type Biz } from "@/lib/neander/performance/rules";
import { inMonth, usePerf } from "./ctx";
import { useWidth } from "./FlowChart";
import { BIZ_ICON, monthName, pct, pts } from "./parts";
import { StemGraph, columnsOf } from "./StemGraph";

type Pick = Biz | "all";
const isPick = (v: unknown): v is Pick => v === "all" || (BIZ as readonly unknown[]).includes(v);

export function MapTab() {
  const { data, itemOf } = usePerf();
  const [biz, setBiz] = useStickyState<Pick>("performance.map", "all", isPick);
  const [via, setVia] = useStickyState<string>("performance.map.via", "", (v) => typeof v === "string");
  const [look, setLook] = useStickyState<"graph" | "list">("performance.map.look", "graph", (v) => v === "graph" || v === "list");
  const [ref, width] = useWidth<HTMLDivElement>();
  const s = data.settlement;
  // 이 달에 손대지 않은 앞 달 성과도, 이 달에 난 결과에서 점수를 받았으면 함께 그린다
  const live = useMemo(() => new Set([...data.items.filter((i) => inMonth(i, data.month)).map((i) => i.id), ...s.flows.flatMap((f) => [f.from, f.to])]), [data.items, data.month, s.flows]);
  const links = useMemo(() => data.links.filter((l) => live.has(l.from) && (!l.to || live.has(l.to))), [data.links, live]);
  const people = useMemo(() => {
    const n = new Map<string, number>();
    links.forEach((l) => l.via && n.set(l.via, (n.get(l.via) ?? 0) + 1));
    return [...n].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  }, [links]);
  const picked = people.some(([p]) => p === via) ? via : "";
  const homeOf = (id: string) => s.items[id]?.biz ?? itemOf(id)?.biz;
  const sheets = picked
    ? [{ key: `via:${picked}`, title: `${picked}${fitJosa(picked, "를")} 거쳐 이어진 일`, biz: undefined, links: links.filter((l) => l.via === picked) }]
    : BIZ.filter((b) => biz === "all" || b === biz).map((b) => ({ key: b as string, title: BIZ_LABEL[b], biz: b as Biz | undefined, links: links.filter((l) => homeOf(l.to ?? l.from) === b) })).filter((x) => x.links.length);
  const moved = s.flows.reduce((n, f) => n + f.points, 0);
  const list = look === "list" || width < 700;

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-6">
        <p className="max-w-[80ch] text-[14px] leading-relaxed text-nd-fg-2">
          {!list && "왼쪽에서 한 일이 오른쪽 결과를 도왔습니다. "}결과가 난 성과는 점수의 일부를 도운 일에 나눠 주고, 합계는 늘지 않습니다. {moved > 0 && `${monthName(data.month)}에는 ${pts(moved)}이 이렇게 옮겨 갔습니다.`}
        </p>
        {width >= 700 && <div className="shrink-0"><SegmentedControl<"graph" | "list"> ariaLabel="보는 방법" value={look} onChange={setLook} options={[{ value: "graph", label: "그림" }, { value: "list", label: "목록" }]} /></div>}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="nd-scroll max-w-full overflow-x-auto"><SegmentedControl<Pick> ariaLabel="사업" value={picked ? ("" as Pick) : biz} onChange={(b) => { setVia(""); setBiz(b); }} options={[{ value: "all", label: "모두" }, ...BIZ.map((b) => ({ value: b, label: BIZ_LABEL[b] }))]} /></div>
        {people.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="사이에 있는 사람 · 회사로 보기">
            {people.slice(0, 5).map(([p, n]) => (
              <button key={p} type="button" aria-pressed={p === picked} onClick={() => setVia(p === picked ? "" : p)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors duration-nd-fast", p === picked ? "border-nd-fg bg-nd-fg text-nd-content" : "border-nd-border bg-nd-content text-nd-fg-2 hover:border-nd-strong hover:text-nd-fg")}>
                <Icon icon={Waypoints} size={13} className="opacity-70" />{p}<span className="nd-num opacity-70">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!sheets.length ? <EmptyState title="이어진 일이 없습니다" description="성과를 열어 「잇기」를 누르면 그 일이 도운 결과와 이을 수 있습니다." /> : sheets.map(({ key, ...x }) => <Sheet key={key} {...x} live={live} width={width - 42} list={list} />)}
      {sheets.length > 0 && <Legend lines={!list} />}
    </div>
  );
}

function Sheet({ title, biz, links, live, width, list }: { title: string; biz?: Biz; links: PerfLink[]; live: Set<string>; width: number; list: boolean }) {
  const { data } = usePerf();
  const flows = data.settlement.flows;
  const stems = useMemo(() => buildStems(links, live, (id) => data.settlement.items[id]?.points ?? 0, new Set(flows.map((f) => f.link))), [links, live, data.settlement, flows]);
  const ids = new Set(links.map((l) => l.id));
  const moved = flows.filter((f) => ids.has(f.link)).reduce((n, f) => n + f.points, 0);
  const drawn = !list && stems.every((x) => columnsOf(x, width).fits);
  return (
    <Card>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="inline-flex items-center gap-2 text-[17px] font-semibold leading-snug text-nd-fg"><Icon icon={biz ? BIZ_ICON[biz] : Waypoints} size={18} className="self-center text-nd-fg-3" />{title}</h2>
        <span className="text-[13px] text-nd-fg-3">이어진 선 {links.length}개{moved > 0.0005 ? ` · 도운 일로 옮긴 점수 ${pts(moved)}` : ""}</span>
      </div>
      {drawn ? <div className="flex flex-wrap gap-x-14 gap-y-8">{stems.map((x) => <StemGraph key={x.id} stem={x} width={width} biz={biz} />)}</div> : <ResultList links={links} />}
    </Card>
  );
}

/** 처음에 펴 두는 결과의 수 — 나머지는 접어 둔다 */
const FIRST = 4;
/** 결과마다 바로 앞에서 도운 일 — 한 연결이 한 번씩만 나온다. 점수가 큰 결과가 위 */
function ResultList({ links }: { links: PerfLink[] }) {
  const { data, itemOf, openItem } = usePerf();
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => {
    const by = new Map<string, PerfLink[]>();
    links.forEach((l) => by.set(l.to ?? `ghost:${l.toText}`, [...(by.get(l.to ?? `ghost:${l.toText}`) ?? []), l]));
    const at = (id: string) => (id.startsWith("ghost:") ? -1 : data.settlement.items[id]?.points ?? 0);
    return [...by].sort((a, b) => at(b[0]) - at(a[0]) || b[1].length - a[1].length);
  }, [links, data.settlement]);
  const moved = (id: string) => data.settlement.flows.filter((f) => f.link === id).reduce((n, f) => n + f.points, 0);
  return (
    <>
    <p className="mb-4 text-[13px] text-nd-fg-3">굵은 제목이 결과이고, 그 아래가 그 결과를 도운 일입니다. 점수가 큰 결과부터 보입니다.</p>
    <ul className="flex flex-col divide-y divide-nd-line">
      {(open || groups.length <= FIRST + 1 ? groups : groups.slice(0, FIRST)).map(([to, rows]) => {
        const item = itemOf(to);
        const v = item && verdictAt(item, data.month);
        return (
          <li key={to} className="py-4 first:pt-0 last:pb-0">
            {item ? <button type="button" onClick={() => openItem(to)} className="text-left text-[15px] font-semibold leading-snug text-nd-fg hover:underline">{item.title}</button> : <p className="text-[15px] font-semibold leading-snug text-nd-fg">{rows[0].toText} <span className="text-[13px] font-normal text-nd-fg-3">아직 결과 전</span></p>}
            <ul className="mt-2.5 flex flex-col gap-2.5 border-l-2 border-nd-line pl-3.5">
              {[...rows].sort((a, b) => (v?.links[b.id] ?? 0) - (v?.links[a.id] ?? 0)).map((l) => {
                const k = v?.links[l.id];
                const m = moved(l.id);
                return (
                  <li key={l.id} className="grid gap-x-6 gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_120px]">
                    <button type="button" onClick={() => openItem(l.from)} className="text-left text-[14px] leading-snug text-nd-fg hover:underline">{itemOf(l.from)?.title}</button>
                    <span className="text-[13px] leading-relaxed text-nd-fg-2">{l.how}</span>
                    <span className="text-[13px] text-nd-fg-3 sm:text-right">{item && isTogether(data.settlement.items, l.from, to) ? "이미 함께 쟀습니다" : k === undefined ? (item ? "심사 전" : "") : LINK_LABEL[k]}{m > 0.0005 && <span className="nd-num block max-sm:inline max-sm:before:content-['_·_']">{pts(m)} 옮김</span>}</span>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
    {groups.length > FIRST + 1 && <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-4 h-10 w-full rounded-nd-md border border-nd-border text-[14px] font-medium text-nd-fg-2 hover:border-nd-strong hover:text-nd-fg">{open ? "접기" : `나머지 결과 ${groups.length - FIRST}개 더 보기`}</button>}
    </>
  );
}

/** 도운 세기마다 얼마를 옮기나 — 목록으로 볼 때는 선 없이 글만 */
const Legend = ({ lines }: { lines: boolean }) => (
  <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-nd-fg-2" aria-label="도운 세기마다 옮기는 점수">
    {LINK_LABEL.map((l, k) => (
      <li key={l} className="inline-flex items-center gap-2">
        {lines && <svg width="34" height="8" aria-hidden><line x1="0" x2="34" y1="4" y2="4" className="stroke-nd-fg-3" strokeWidth={1 + k * 1.1} strokeDasharray={k === 0 ? "2 4" : undefined} /></svg>}
        {l} · {k ? `점수의 ${pct(LINK_SHARE[k as 0 | 1 | 2 | 3], 0)}` : "옮기지 않음"}
      </li>
    ))}
    {lines && <li className="inline-flex items-center gap-2"><svg width="34" height="8" aria-hidden><line x1="0" x2="34" y1="4" y2="4" className="stroke-nd-fg-3" strokeWidth={1.25} strokeDasharray="5 5" /></svg>아직 결과 전이거나 심사 전</li>}
  </ul>
);
