"use client";

// ============================================================
//  이어진 일 — 어떤 일이 어떤 결과를 도왔는지
// ------------------------------------------------------------
//  사업마다 한 장, 그 안에 결과마다 한 묶음. 점수가 많이 옮겨 간 결과부터 몇 개만 펴 두고 나머지는 접는다.
//  사이에 있는 사람을 고르면 그 사람을 거친 일만 모아 본다.
// ============================================================
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Waypoints } from "lucide-react";
import { Card, Collapse, EmptyState, Icon, SegmentedControl, cn, useStickyState } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { linkedGroups, type Linked } from "@/lib/neander/performance/linked";
import type { PerfLink } from "@/lib/neander/performance/model";
import { BIZ, BIZ_LABEL, LINK_SHARE, type Biz } from "@/lib/neander/performance/rules";
import { inMonth, usePerf } from "./ctx";
import { LinkGroup } from "./LinkGroup";
import { BIZ_ICON, monthName, pct, pts, useWidth } from "./parts";

type Pick = Biz | "all";
const isPick = (v: unknown): v is Pick => v === "all" || (BIZ as readonly unknown[]).includes(v);
/** 이보다 좁으면 결과 아래에 도운 일을 적는다 */
const WIDE = 860;
/** 처음에 펴 두는 결과의 수 — 사업을 골랐거나 사람을 골랐으면 더 많이 */
const FEW = 3;

export function MapTab() {
  const { data, itemOf } = usePerf();
  const [biz, setBiz] = useStickyState<Pick>("performance.map", "all", isPick);
  const [via, setVia] = useStickyState<string>("performance.map.via", "", (v) => typeof v === "string");
  const [ref, width] = useWidth<HTMLDivElement>();
  const s = data.settlement;
  // 이 달에 손대지 않은 앞 달 성과도, 이 달에 난 결과에서 점수를 받았으면 함께 보인다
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
  const helped = new Set(s.flows.map((f) => f.to)).size;

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <div>
        <h2 className="text-[22px] font-extrabold leading-snug text-nd-fg">{moved > 0 ? `${monthName(data.month)}에는 결과 ${helped}건이 다른 일의 도움을 받았고, ${pts(moved)}이 도운 일로 옮겨 갔습니다` : "한 일이 어떤 결과로 이어졌는지 봅니다"}</h2>
        <p className="mt-1.5 text-[16px] leading-relaxed text-nd-fg-2">
          결과가 난 성과는 심사가 본 도움의 크기에 따라 자기 점수의 {pct(LINK_SHARE[1], 0)} · {pct(LINK_SHARE[2], 0)} · {pct(LINK_SHARE[3], 0)}를 도운 일에 나눠 줍니다. 나눠 줄 뿐이라 합계는 늘지 않습니다.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="nd-scroll max-w-full overflow-x-auto"><SegmentedControl<Pick> ariaLabel="사업" value={picked ? ("" as Pick) : biz} onChange={(b) => { setVia(""); setBiz(b); }} options={[{ value: "all", label: "모두" }, ...BIZ.map((b) => ({ value: b, label: BIZ_LABEL[b] }))]} /></div>
        {people.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="사이에 있는 사람 · 회사로 보기">
            {people.slice(0, 5).map(([p, n]) => (
              <button key={p} type="button" aria-pressed={p === picked} onClick={() => setVia(p === picked ? "" : p)} className={cn("inline-flex h-10 items-center gap-1.5 rounded-nd-md border px-3.5 text-[16px] transition-colors duration-nd-fast", p === picked ? "border-nd-fg bg-nd-fg text-nd-content" : "border-nd-border bg-nd-content text-nd-fg hover:border-nd-strong")}>
                <Icon icon={Waypoints} size={16} className="opacity-70" />{p}<span className="nd-num opacity-70">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!sheets.length ? <EmptyState title="이어진 일이 없습니다" description="성과를 열어 「잇기」를 누르면 그 일이 도운 결과와 이을 수 있습니다." /> : sheets.map(({ key, ...x }) => <Sheet key={key} {...x} wide={width >= WIDE} first={sheets.length > 1 ? FEW : 8} />)}
    </div>
  );
}

function Sheet({ title, biz, links, wide, first }: { title: string; biz?: Biz; links: PerfLink[]; wide: boolean; first: number }) {
  const { data } = usePerf();
  const groups = useMemo(() => linkedGroups(links, data.settlement, data.items), [links, data.settlement, data.items]);
  const done = groups.filter((g) => g.to);
  const wait = groups.filter((g) => !g.to);
  const moved = done.reduce((n, g) => n + g.moved, 0);
  // 심사가 도왔다고 본 것이 있는 결과만 펴 둔다. 하나만 남으면 접지 않는다
  const sure = done.filter((g) => g.sure);
  const main = sure.length ? sure : done;
  const head = main.length <= first + 1 ? main : main.slice(0, first);
  const rest = done.filter((g) => !head.includes(g));
  return (
    <Card padding="none">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pb-2 pt-5 sm:px-7">
        <h3 className="inline-flex items-center gap-2 text-[20px] font-extrabold leading-snug text-nd-fg"><Icon icon={biz ? BIZ_ICON[biz] : Waypoints} size={20} className="text-nd-fg-3" />{title}</h3>
        <span className="text-[16px] text-nd-fg-2">{moved > 0.0005 && <>도운 일로 옮긴 점수 <b className="nd-num text-nd-fg">{pts(moved)}</b></>}</span>
      </div>
      <Groups list={head} biz={biz} wide={wide} />
      {rest.length > 0 && <More label={`나머지 결과 ${rest.length}건`}><Groups list={rest} biz={biz} wide={wide} /></More>}
      {wait.length > 0 && <More label={`아직 결과를 기다리는 일 ${wait.reduce((n, g) => n + g.helps.length, 0)}건`}><Groups list={wait} biz={biz} wide={wide} /></More>}
    </Card>
  );
}
const Groups = ({ list, biz, wide }: { list: Linked[]; biz?: Biz; wide: boolean }) => (
  <ul className="divide-y divide-nd-border px-5 sm:px-7">{list.map((g) => <li key={g.key} className="py-5"><LinkGroup g={g} biz={biz} wide={wide} /></li>)}</ul>
);
function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-nd-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-1 px-5 py-4 text-left text-[16px] font-bold text-nd-accent-strong hover:bg-nd-fg/[.025] sm:px-7">{label} {open ? "접기" : "펼치기"}<Icon icon={open ? ChevronUp : ChevronDown} size={18} /></button>
      <Collapse open={open}>{children}</Collapse>
    </div>
  );
}
