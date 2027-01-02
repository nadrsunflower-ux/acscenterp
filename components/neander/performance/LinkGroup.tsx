"use client";

// ============================================================
//  이어진 일 한 묶음 — 왼쪽은 도운 일과 그 까닭, 오른쪽은 결과. 사이의 선이 얼마나 도왔는지
// ------------------------------------------------------------
//  까닭은 마우스를 올리지 않아도 글로 다 보인다. 선은 굽지 않고, 굵기 옆에 세기와 옮긴 점수를 그대로 적는다.
//  모두 같은 사람을 거쳤으면 그 이름이 화살표 가운데에 한 번 선다. 좁은 화면은 결과를 위에 두고 아래로 적는다.
// ============================================================
import { Fragment } from "react";
import { Waypoints } from "lucide-react";
import { Icon, cn } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { sameVia, type Help, type Linked } from "@/lib/neander/performance/linked";
import { BIZ_LABEL, LINK_LABEL, type Biz } from "@/lib/neander/performance/rules";
import { usePerf } from "./ctx";
import { Dot, pts } from "./parts";

/** 세기마다 선의 굵기 — 확인하지 못한 것은 점선 */
const WEIGHT = [2, 2, 4, 7];
const INK = "#8a98ad";
const through = (via: string) => `${via}${fitJosa(via, "를")} 거쳐`;

/** 얼마나 도왔나 */
function Strength({ h, waiting }: { h: Help; waiting: boolean }) {
  return (
    <span className="text-nd-fg-2">
      {waiting ? "아직 결과 전" : h.together ? "이미 함께 쟀습니다" : h.k === undefined ? "결과가 심사 전" : LINK_LABEL[h.k]}
      {h.moved > 0.0005 && <b className="nd-num ml-1.5 whitespace-nowrap text-[16px] font-bold text-nd-fg">{pts(h.moved)}</b>}
    </span>
  );
}
function Work({ h, biz }: { h: Help; biz?: Biz }) {
  const { data, itemOf, openItem } = usePerf();
  const from = data.settlement.items[h.link.from]?.biz ?? itemOf(h.link.from)?.biz;
  return (
    <>
      <button type="button" onClick={() => openItem(h.link.from)} className="text-left text-[16px] font-bold leading-snug text-nd-fg hover:underline">{itemOf(h.link.from)?.title}</button>
      {from && biz && from !== biz && <span className="ml-2 whitespace-nowrap text-[15px] text-nd-fg-3">{BIZ_LABEL[from]}</span>}
      <p className="mt-1 max-w-[76ch] text-[15px] leading-relaxed text-nd-fg-2">{h.link.how}</p>
    </>
  );
}

function Result({ g }: { g: Linked }) {
  const { data, itemOf, execOf, openItem } = usePerf();
  const item = g.to ? itemOf(g.to) : undefined;
  if (!item) return <div className="w-full rounded-nd-lg border-2 border-dashed border-nd-border px-5 py-4"><p className="text-[17px] font-bold leading-snug text-nd-fg">{g.text}</p><p className="mt-1 text-[15px] text-nd-fg-2">아직 결과 전</p></div>;
  const s = data.settlement;
  // 이 결과가 또 다른 결과를 도왔으면 그쪽으로 이어 읽게 한다
  const next = [...new Set(s.flows.filter((f) => f.from === item.id && f.points > 0.0005).sort((a, b) => b.points - a.points).map((f) => f.to))].flatMap((id) => itemOf(id) ?? []);
  return (
    <div className="w-full min-w-0 rounded-nd-lg border-2 border-nd-border bg-nd-content">
      <button type="button" onClick={() => openItem(item.id)} className="group block w-full px-5 py-4 text-left">
        <span className="block text-[17px] font-bold leading-snug text-nd-fg group-hover:underline">{item.title}</span>
        <span className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[15px] text-nd-fg-2">
          <b className="nd-num text-[17px] font-extrabold text-nd-fg">{pts(s.items[item.id]?.points ?? 0)}</b>
          {item.people.map((p) => execOf(p.id) && <span key={p.id} className="inline-flex items-center gap-1.5"><Dot color={execOf(p.id)!.color} />{execOf(p.id)!.name}</span>)}
        </span>
      </button>
      {next.length > 0 && (
        <p className="border-t border-nd-line px-5 py-3 text-[15px] leading-relaxed text-nd-fg-2">
          이 결과가 다시 도운 일: {next.slice(0, 2).map((n, i) => <Fragment key={n.id}>{i > 0 && ", "}<button type="button" onClick={() => openItem(n.id)} className="text-left text-nd-fg underline decoration-nd-border underline-offset-4 hover:decoration-nd-fg">{n.title}</button></Fragment>)}{next.length > 2 && ` 외 ${next.length - 2}건`}
        </p>
      )}
    </div>
  );
}

export function LinkGroup({ g, biz, wide }: { g: Linked; biz?: Biz; wide: boolean }) {
  const via = sameVia(g);
  const waiting = !g.to;
  const n = g.helps.length;
  if (!wide) {
    return (
      <div>
        <Result g={g} />
        <ul className="ml-5 border-l-2 border-nd-border pl-5 pt-3">
          <li className="pb-3 text-[15px] text-nd-fg-2">{waiting ? "이 결과를 기다리는 일" : "이 결과를 도운 일"}</li>
          {g.helps.map((h) => (
            <li key={h.link.id} className="pb-5 last:pb-1">
              <Work h={h} biz={biz} />
              <p className="mt-1 text-[15px] leading-relaxed">{h.link.via && <span className="text-nd-fg-2">{through(h.link.via)} · </span>}<Strength h={h} waiting={waiting} /></p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className={cn("grid", via ? "grid-cols-[minmax(0,1fr)_210px_minmax(0,1fr)] min-[1700px]:grid-cols-[minmax(0,1.15fr)_230px_minmax(0,1fr)]" : "grid-cols-[minmax(0,1.3fr)_270px_minmax(0,1fr)]")}>
      {g.helps.map((h, i) => {
        const weak = waiting || (!h.k && !h.together);
        return (
          <Fragment key={h.link.id}>
            <div className={cn("self-center py-3.5", i > 0 && "border-t border-nd-line")} style={{ gridColumn: 1, gridRow: i + 1 }}><Work h={h} biz={biz} /></div>
            <div className="relative min-h-[104px]" style={{ gridColumn: 2, gridRow: i + 1 }}>
              {h.link.via && !via && <span className="absolute bottom-[calc(50%+9px)] left-6 right-4 text-[15px] leading-snug text-nd-fg-2">{through(h.link.via)}</span>}
              <span aria-hidden className="absolute left-6 right-0 top-1/2 -translate-y-1/2" style={{ borderTop: `${WEIGHT[weak ? 0 : h.k ?? 1]}px ${weak ? "dashed" : "solid"} ${INK}` }} />
              <span className="absolute left-6 right-4 top-[calc(50%+9px)] text-[15px] leading-snug"><Strength h={h} waiting={waiting} /></span>
              {n > 1 && <span aria-hidden className="absolute right-0 w-[2px]" style={{ top: i ? 0 : "50%", bottom: i < n - 1 ? 0 : "50%", backgroundColor: INK }} />}
            </div>
          </Fragment>
        );
      })}
      <div className="flex items-center self-center" style={{ gridColumn: 3, gridRow: `1 / span ${n}` }}>
        {via && (
          <>
            <span aria-hidden className="h-[2px] w-4 shrink-0" style={{ backgroundColor: INK }} />
            <span className="inline-flex max-w-[150px] shrink-0 items-center gap-1.5 rounded-nd-md border-2 border-nd-border bg-nd-content px-3 py-2 text-[16px] font-bold leading-snug text-nd-fg"><Icon icon={Waypoints} size={17} className="shrink-0 text-nd-fg-3" />{via}</span>
          </>
        )}
        <svg aria-hidden width={34} height={16} className="shrink-0"><path d="M0 8H24" stroke={INK} strokeWidth={2} strokeDasharray={waiting ? "5 4" : undefined} /><path d="M22 1.5L32 8L22 14.5Z" fill={INK} /></svg>
        <Result g={g} />
      </div>
    </div>
  );
}
