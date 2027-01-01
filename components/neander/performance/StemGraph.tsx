"use client";

// ============================================================
//  이어진 일 그림 한 줄기 — 왼쪽이 먼저 한 일, 오른쪽이 결과
// ------------------------------------------------------------
//  선이 굵을수록 심사가 도움을 크게 본 것이다. 칸에 마우스나 초점을 두면 그 일과 앞뒤로
//  닿는 것만 남고, 바로 이어진 까닭이 옆에 뜬다. 누르면 그 성과의 상세가 열린다.
// ============================================================
import { useId, useMemo, useState } from "react";
import { Waypoints } from "lucide-react";
import { Icon, cn } from "@/components/neander/ui";
import { verdictAt } from "@/lib/neander/performance/engine";
import { chainOf, placeStem, type GraphEdge, type GraphNode, type Stem } from "@/lib/neander/performance/graph";
import { BIZ_LABEL, BIZ_SHORT, LINK_LABEL, type Biz } from "@/lib/neander/performance/rules";
import { usePerf, writtenIn } from "./ctx";
import { BIZ_ICON, monthName, num, pts } from "./parts";

const MIN = 126;
const MAX = 226;
const HUB = 104;
/** 칸 사이 — 넉넉할 때와 좁을 때 */
const LANE = 40;
const TIGHT = 30;
const TIP = 348;

/** 칸 너비 — 사람 이름만 서는 칸은 좁게 */
export function columnsOf(stem: Stem, width: number) {
  const hub = Array.from({ length: stem.cols }, (_, c) => stem.nodes.filter((n) => n.col === c && n.kind !== "bend").every((n) => n.kind === "via"));
  const hubs = hub.filter(Boolean).length;
  const each = (gap: number) => (width - hubs * HUB - (stem.cols - 1) * gap) / Math.max(1, stem.cols - hubs);
  const w = Math.min(MAX, each(LANE) >= 138 ? each(LANE) : Math.min(138, each(TIGHT)));
  const widths = hub.map((h) => (h ? HUB : w));
  const used = widths.reduce((a, b) => a + b, 0);
  const lane = stem.cols > 1 ? Math.min(132, (width - used) / (stem.cols - 1)) : 0;
  const x = widths.map((_, c) => widths.slice(0, c).reduce((a, b) => a + b + lane, 0));
  return { fits: w >= MIN, w, widths, x, total: used + lane * (stem.cols - 1) };
}
/** 13px 글자로 몇 줄이 되나 — 한글은 넓고 숫자 · 영문은 좁다. 한 줄보다 긴 낱말은 가운데서 끊긴다 */
const linesOf = (text: string, w: number) => {
  let line = 1;
  let at = 0;
  text.split(" ").forEach((word) => {
    const len = [...word].reduce((n, ch) => n + (/[ -~]/.test(ch) ? 7.2 : 12.4), 0);
    if (at && at + 4 + len > w) {
      line += 1;
      at = len;
    } else at += (at ? 4 : 0) + len;
    for (; at > w; at -= w) line += 1;
  });
  return line;
};
/** 사이에 선 이름 — 한 줄에 다 들어갈 때만 앞에 그림 표시를 둔다 */
const hubOf = (name: string) => {
  const mark = linesOf(name, HUB - 37) === 1;
  return { mark, h: (mark ? 1 : Math.min(3, linesOf(name, HUB - 20))) * 16 + 18 };
};

export function StemGraph({ stem: shape, width, biz }: { stem: Stem; width: number; biz?: Biz }) {
  const { data, itemOf, openItem } = usePerf();
  const [hover, setHover] = useState<string | null>(null);
  /** 화살촉 이름 — 줄기 이름에는 띄어쓰기가 들 수 있어 쓰지 않는다 */
  const tip = `tip${useId().replace(/\W/g, "")}`;
  const cols = columnsOf(shape, width);
  const stem = useMemo(() => placeStem(shape, (n) => {
    if (n.kind === "bend") return 12;
    if (n.kind === "via") return hubOf(n.label ?? "").h;
    return Math.min(4, linesOf(itemOf(n.id)?.title ?? n.label ?? "", cols.w - 24)) * 17 + 36;
  }, 14), [shape, cols.w, itemOf]);
  const lit = useMemo(() => (hover ? chainOf(stem, hover) : null), [stem, hover]);
  const at = useMemo(() => new Map(stem.nodes.map((n) => [n.id, n])), [stem]);

  /** 모인 선은 그 안에서 가장 센 도움으로 — 아직 심사 전이면 없음 */
  const strength = (e: GraphEdge) => {
    const ks = e.links.map((l) => {
      const to = itemOf(data.links.find((x) => x.id === l)?.to ?? "");
      return to && verdictAt(to, data.month)?.links[l];
    }).filter((k): k is number => k !== undefined);
    return ks.length ? Math.max(...ks) : undefined;
  };
  const mid = (n: GraphNode) => cols.x[n.col] + cols.widths[n.col] / 2;
  /** 지나가는 자리도 칸만큼 곧게 지난다 — 선은 칸 사이에서만 꺾여, 다른 성과의 뒤로 숨지 않는다 */
  const half = (n: GraphNode) => (n.kind === "bend" ? cols.widths[n.col] : n.kind === "via" ? HUB : cols.w) / 2;
  const path = (e: GraphEdge) => {
    const row = [e.from, ...e.bends, e.to].map((id) => at.get(id)!);
    return row.slice(1).map((b, i) => {
      const a = row[i];
      const x0 = mid(a) + half(a);
      const x1 = mid(b) - half(b) - (b.kind === "bend" ? 0 : 7);
      const y0 = a.y + a.h / 2;
      const y1 = b.y + b.h / 2;
      const m = (x0 + x1) / 2;
      return `${i ? "L" : "M"}${x0},${y0}C${m},${y0} ${m},${y1} ${x1},${y1}`;
    }).join("");
  };
  const bind = (id: string) => ({ onMouseEnter: () => setHover(id), onFocus: () => setHover(id), onBlur: () => setHover(null) });

  return (
    <div className="relative" style={{ height: stem.height, width: cols.total }} onMouseLeave={() => setHover(null)}>
      <svg className="absolute inset-0 overflow-visible" width={cols.total} height={stem.height} aria-hidden>
        <defs><marker id={tip} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0.5L7,4L0,7.5Z" className="fill-nd-fg-3" /></marker></defs>
        {stem.edges.map((e) => {
          const k = strength(e);
          const on = !lit || lit.edges.has(e.id);
          return <path key={e.id} d={path(e)} fill="none" markerEnd={`url(#${tip})`} className={cn("transition-opacity duration-nd", lit && on ? "stroke-nd-accent" : "stroke-nd-fg-3")} strokeWidth={k === undefined ? 1.25 : 1 + k * 1.1} strokeDasharray={k === undefined ? "5 5" : k === 0 ? "2 4" : undefined} style={{ opacity: on ? (lit ? 0.9 : 0.55) : 0.08 }} />;
        })}
      </svg>
      {stem.nodes.filter((n) => n.kind !== "bend").map((n) => {
        const item = itemOf(n.id);
        const on = !lit || lit.nodes.has(n.id);
        const style = { left: mid(n) - half(n), top: n.y, width: half(n) * 2, height: n.h };
        const fade = cn("absolute transition-[opacity,border-color,box-shadow] duration-nd", !on && "opacity-20");
        if (n.kind === "via") return <div key={n.id} tabIndex={0} {...bind(n.id)} style={style} className={cn(fade, "flex items-center justify-center gap-1.5 rounded-[17px] bg-nd-fg px-2.5 text-[13px] font-medium leading-4 text-nd-content")}>{hubOf(n.label ?? "").mark && <Icon icon={Waypoints} size={13} className="shrink-0 opacity-70" />}<span className="line-clamp-3 text-center [overflow-wrap:anywhere]">{n.label}</span></div>;
        if (!item) return <div key={n.id} tabIndex={0} {...bind(n.id)} style={style} className={cn(fade, "flex flex-col justify-center rounded-nd-md border border-dashed border-nd-strong bg-nd-content px-3")}><span className="line-clamp-4 text-[13px] leading-[17px] text-nd-fg-2">{n.label}</span><span className="mt-0.5 text-[12px] text-nd-fg-3">아직 결과 전</span></div>;
        const score = data.settlement.items[n.id];
        const home = score?.biz ?? item.biz;
        return (
          <button key={n.id} type="button" onClick={() => openItem(n.id)} {...bind(n.id)} style={style}
            className={cn(fade, "flex flex-col justify-center rounded-nd-md border px-3 text-left hover:shadow-nd-card", biz && home !== biz ? "bg-nd-sunken" : "bg-nd-content", hover === n.id ? "border-nd-accent" : "border-nd-border")}>
            <span className="line-clamp-4 text-[13px] font-medium leading-[17px] text-nd-fg">{item.title}</span>
            <span className="mt-1 flex items-center gap-1.5 text-[12px] leading-none text-nd-fg-3">
              <span title={BIZ_LABEL[home]} className="shrink-0"><Icon icon={BIZ_ICON[home]} size={12} /></span>
              {/* 다른 사업의 이름은 한 줄에 들어갈 때만 — 모자라면 다음 줄로 밀려 보이지 않는다 */}
              <span className="nd-num -my-0.5 flex h-4 min-w-0 flex-wrap gap-x-1 overflow-hidden leading-4">
                <span className="whitespace-nowrap">{score ? `${num(score.points - score.given + score.received)}점` : writtenIn(item) < data.month ? `${monthName(writtenIn(item))}에 한 일` : "심사 전"}</span>
                {biz && home !== biz && <span className="whitespace-nowrap">· {BIZ_SHORT[home]}</span>}
              </span>
              <span className="ml-auto flex shrink-0 gap-0.5">{data.execs.filter((e) => item.people.some((p) => p.id === e.id)).map((e) => <span key={e.id} title={e.name} className="h-2 w-2 rounded-full" style={{ backgroundColor: e.color }} />)}</span>
            </span>
          </button>
        );
      })}
      {hover && at.has(hover) && <Why node={at.get(hover)!} links={[...new Set(stem.edges.filter((e) => e.from === hover || e.to === hover).flatMap((e) => e.links))]} left={Math.max(0, Math.min(cols.total - TIP, mid(at.get(hover)!) - TIP / 2))} height={stem.height} />}
    </div>
  );
}

/** 바로 이어진 일과 그 까닭 */
function Why({ node, links, left, height }: { node: GraphNode; links: string[]; left: number; height: number }) {
  const { data, itemOf } = usePerf();
  const name = (id?: string, text?: string) => (id ? itemOf(id)?.title : text) ?? "";
  const rows = data.links.filter((l) => links.includes(l.id));
  if (!rows.length) return null;
  const moved = (id: string) => data.settlement.flows.filter((f) => f.link === id).reduce((n, f) => n + f.points, 0);
  const below = node.y + node.h + 8;
  const up = below + 150 > height + 60 && node.y > 150;
  return (
    <div role="tooltip" className="pointer-events-none absolute z-20 rounded-nd-md border border-nd-border bg-nd-content px-3.5 py-3 shadow-nd-float animate-in fade-in duration-nd" style={{ left, width: TIP, ...(up ? { bottom: height - node.y + 8 } : { top: below }) }}>
      <ul className="flex flex-col gap-2.5">
        {rows.slice(0, 4).map((l) => {
          const out = l.from === node.id;
          const to = itemOf(l.to ?? "");
          const k = to && verdictAt(to, data.month)?.links[l.id];
          const m = moved(l.id);
          return (
            <li key={l.id} className="text-[13px] leading-snug">
              <span className="line-clamp-2 font-medium text-nd-fg">{out ? `→ ${name(l.to, l.toText)}` : `← ${name(l.from)}`}</span>
              <span className="mt-0.5 line-clamp-2 text-nd-fg-2">{l.how}</span>
              {k !== undefined && <span className="mt-0.5 block text-nd-fg-3">심사: {LINK_LABEL[k]}{m > 0.0005 ? ` · ${pts(m)} 옮김` : ""}</span>}
            </li>
          );
        })}
      </ul>
      {rows.length > 4 && <p className="mt-2 text-[13px] text-nd-fg-3">이 밖에 {rows.length - 4}개가 더 이어져 있습니다</p>}
    </div>
  );
}
